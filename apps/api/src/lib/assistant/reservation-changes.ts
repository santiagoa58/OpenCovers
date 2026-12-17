import { addDays } from "../time";
import { segment } from "./tool-support";
import type { ToolEnv } from "./tool-env";
import type { VenueAnswer } from "./venue-api";
import { list, record, type TableView } from "./views";

/**
 * Changing where and when parties sit, one party or many, as one change (ADR-0027, amended 2026-12-16). The engine's
 * seating plan does the work: its suggestion picks one free table for each party whose tables do not suit it any more,
 * leaving every other party where it is, and applying the plan writes all of it in one transaction or none of it. The
 * change is worked out before the person is asked, so a party that cannot be placed goes back to the model with the
 * ways out, and never becomes a card that fails.
 */

/** One party of the change, as the model asks for it. Fields left out stay as they are. */
export interface PartyChange {
  reservationId: string;
  time?: string;
  partySize?: number;
  stayMinutes?: number;
  area?: string;
  tables?: string[];
}

/** A party as it is now, read from the API, with what the plan needs of it. */
interface Party {
  id: string;
  version: number;
  date: string;
  time: string;
  partySize: number;
  stayMinutes: number;
  zone: string;
  tables: string[];
  status: string;
  guestName?: string;
}

/** Where and when a party sits, in the words the person and the model use. */
export interface Placement {
  time: string;
  partySize: number;
  stayMinutes: number;
  area?: string;
  tables: string[];
}

/** One party of a change that can be made: as it is, and as it would be. */
export interface ChangeRow {
  reservationId: string;
  guestName?: string;
  date: string;
  before: Placement;
  after: Placement;
}

/** What the plan would write for one party, and what Undo writes to put it back. */
export interface PlanChange {
  id: string;
  expectedVersion: number;
  time: string;
  partySize: number;
  durationMinutes: number;
  zone: string;
  tables: string[];
}

export interface WorkedOut {
  ok: true;
  date: string;
  rows: ChangeRow[];
  /** The body of the seating plan that makes it, and the one that takes it back once it is made. */
  plan: PlanChange[];
  back: (Omit<PlanChange, "expectedVersion"> & { expectedVersion?: number })[];
}

/** A way out for a party that cannot be placed, with the change that takes it. */
interface WayOut {
  does: string;
  change: { reservationId: string; guestName?: string; time?: string; tables?: string[]; stayMinutes?: number }[];
}

export interface Unplaced {
  reservationId: string;
  guestName?: string;
  wanted: Placement;
  why: string;
  waysOut: WayOut[];
}

export type Refusal = { ok: false; code: string; message: string; unplaced?: Unplaced[]; canChange?: ChangeRow[] };
export type Outcome = WorkedOut | Refusal;

const refuse = (code: string, message: string, more: Partial<Refusal> = {}): Refusal => ({ ok: false, code, message, ...more });

const CHANGEABLE = ["booked", "seated"];

const text = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);

function partyOf(raw: unknown): Party {
  const row = record(raw);
  return {
    id: String(row.id ?? ""),
    version: Number(row.version ?? 0),
    date: String(row.date ?? ""),
    time: String(row.time ?? ""),
    partySize: Number(row.partySize ?? 0),
    stayMinutes: Number(row.durationMinutes ?? 0),
    zone: String(row.zone ?? ""),
    tables: list(row.tables).map(String).sort(),
    status: String(row.status ?? ""),
    guestName: text(record(row.guest).name),
  };
}

/** Table names for ids, and the area a stored zone is shown as. */
function namer(catalog: TableView[]) {
  const name = (id: string) => catalog.find((table) => table.id === id)?.name ?? id;
  return { names: (ids: string[]) => ids.map(name) };
}

function placementOf(party: Pick<Party, "time" | "partySize" | "stayMinutes" | "zone" | "tables">, names: (ids: string[]) => string[]): Placement {
  return {
    time: party.time,
    partySize: party.partySize,
    stayMinutes: party.stayMinutes,
    ...(party.zone ? { area: party.zone } : {}),
    tables: names(party.tables),
  };
}

/** The areas of the restaurant, as its tables name them. */
const areasOf = (catalog: TableView[]) => [...new Set(catalog.map((table) => table.zone ?? "").filter((zone) => zone !== ""))];

/** The stored area for the one the model named: the same words in any case, `""` for none. */
function zoneFor(area: string, catalog: TableView[]): string | undefined {
  const wanted = area.trim().toLowerCase();
  if (wanted === "") return "";
  return areasOf(catalog).find((zone) => zone.toLowerCase() === wanted);
}

interface Read {
  parties: Party[];
  catalog: TableView[];
}

async function readParties(env: ToolEnv, changes: PartyChange[]): Promise<Read | Refusal> {
  const [catalog, answers] = await Promise.all([
    env.tableCatalog(),
    Promise.all(changes.map((change) => env.api.get(`/reservations/${segment(change.reservationId)}`))),
  ]);
  const missing = changes.filter((_, index) => !answers[index]?.ok).map((change) => change.reservationId);
  if (missing.length) {
    return refuse(
      "reservation_not_found",
      "These ids are no reservation of this restaurant. A party that is only in an unsaved seating plan has no reservation yet: change it in the plan, or ask the person to save the plan first.",
      { unplaced: missing.map((id) => ({ reservationId: id, wanted: { time: "", partySize: 0, stayMinutes: 0, tables: [] }, why: "not found", waysOut: [] })) },
    );
  }
  return { parties: answers.map((answer) => partyOf(answer.ok ? answer.data : null)), catalog };
}

/** What each party would become, before any table is picked: refused when the request itself cannot be done. */
function targetsOf(changes: PartyChange[], { parties, catalog }: Read, tableIds: Map<string, string[]>): Map<string, PlanChange & { named: boolean }> | Refusal {
  const closed = parties.filter((party) => !CHANGEABLE.includes(party.status));
  if (closed.length) {
    return refuse("invalid_transition", `Only booked or seated parties can be changed. ${closed.map((party) => `${party.guestName ?? party.id} is ${party.status}`).join("; ")}.`);
  }
  const days = [...new Set(parties.map((party) => party.date))];
  if (days.length > 1) return refuse("several_days", `These parties are on ${days.length} days (${days.join(", ")}). Send one change per day.`);
  const targets = new Map<string, PlanChange & { named: boolean }>();
  for (const [index, change] of changes.entries()) {
    const party = parties[index] as Party;
    const zone = change.area === undefined ? party.zone : zoneFor(change.area, catalog);
    if (zone === undefined) {
      return refuse("area_not_found", `The restaurant has no area called ${JSON.stringify(change.area)}. Its areas: ${areasOf(catalog).join(", ") || "none"}.`);
    }
    const time = change.time ?? party.time;
    const stay = change.stayMinutes ?? party.stayMinutes;
    const named = tableIds.get(party.id);
    // A party asked into another area leaves its tables for the suggestion to seat it there; one that keeps its
    // area keeps its tables while they still suit it.
    const tables = named ?? (zone !== party.zone ? [] : party.tables);
    targets.set(party.id, {
      id: party.id, expectedVersion: party.version, time, partySize: change.partySize ?? party.partySize,
      durationMinutes: stay, zone, tables, named: named !== undefined,
    });
  }
  return targets;
}

/** The ids of the tables the model named, party by party: a name the restaurant does not have is refused. */
async function namedTables(env: ToolEnv, changes: PartyChange[], catalog: TableView[]): Promise<Map<string, string[]> | Refusal> {
  const named = new Map<string, string[]>();
  for (const change of changes) {
    if (!change.tables) continue;
    const ids = (await env.tableIds(change.tables)) ?? [];
    const unknown = change.tables.filter((_, index) => !catalog.some((table) => table.id === ids[index]));
    if (unknown.length) return refuse("table_not_found", `No table is called ${unknown.map((name) => JSON.stringify(name)).join(", ")}. Read the tables with listTables.`);
    named.set(change.reservationId, [...new Set(ids)].sort());
  }
  return named;
}

/** The other parties of the day, which stay where they are: the suggestion may not move them. */
async function othersOf(env: ToolEnv, date: string, changing: Set<string>): Promise<Party[] | Refusal> {
  const answer = await env.api.get("/reservations/search", { dateStart: date, dateEnd: addDays(date, 1) });
  if (!answer.ok) return refuse(answer.code, "The reservations of that day could not be read.");
  return list(record(answer.data).reservations)
    .map(partyOf)
    .filter((party) => party.date === date && CHANGEABLE.includes(party.status) && !changing.has(party.id));
}

type CheckParty = Record<string, unknown>;
type Answered = { id?: string; tables: string[]; overbooking: unknown };
type Problem = {
  kind: string;
  parties: { id?: string; clientId?: string }[];
  fixes: { kind: string; edits: { id?: string; clientId?: string; tables?: string[]; time?: string; durationMinutes?: number }[] }[];
  reason?: { code?: string };
};

async function check(env: ToolEnv, date: string, mode: "check" | "suggest", parties: CheckParty[]): Promise<VenueAnswer> {
  return env.api.post("/seating-plan/check", "check", { date, mode, parties });
}

const asPlan = (target: PlanChange): CheckParty => ({
  id: target.id, expectedVersion: target.expectedVersion, time: target.time, partySize: target.partySize,
  durationMinutes: target.durationMinutes, zone: target.zone, tables: target.tables,
});

/** What a problem of the check means for the person, in a few words the model can say in its own. */
function whyOf(problem: Problem | undefined, hadTable: boolean): string {
  if (!problem) return hadTable ? "no single free table fits it then" : "no table";
  if (problem.kind === "not_bookable") return `that time cannot be booked: ${problem.reason?.code ?? "not bookable"}`;
  if (problem.kind === "table_unavailable") return "the floor layout on then does not offer that table";
  if (problem.kind === "table_too_small") return "that table is too small for the party";
  if (problem.kind === "table_clash" || problem.kind === "table_held") return "that table is taken then";
  if (problem.kind === "not_enough_seats") return "the restaurant has not enough seats then for every party";
  if (problem.kind === "no_table" && !hadTable) return "it has no table yet";
  return "no single free table fits it then";
}

const WAY_OUT: Record<string, string> = {
  table: "Give it this table",
  join: "Join these neighbouring tables for it",
  move: "Move another party to free a table",
  time: "Another time with a free table",
  stay: "A shorter visit that fits",
};

function waysOutOf(problem: Problem | undefined, parties: Map<string, Party>, names: (ids: string[]) => string[]): WayOut[] {
  return (problem?.fixes ?? []).map((fix) => ({
    does: WAY_OUT[fix.kind] ?? fix.kind,
    change: fix.edits.map((edit) => ({
      reservationId: edit.id ?? edit.clientId ?? "",
      guestName: parties.get(edit.id ?? edit.clientId ?? "")?.guestName,
      ...(edit.time ? { time: edit.time } : {}),
      ...(edit.tables ? { tables: names(edit.tables) } : {}),
      ...(edit.durationMinutes ? { stayMinutes: edit.durationMinutes } : {}),
    })),
  }));
}

/** Every party of the change at the tables the suggestion gave it. */
function placed(targets: PlanChange[], answer: unknown): PlanChange[] {
  const answered = list(record(answer).parties).map((raw) => record(raw) as Answered);
  return targets.map((target) => ({ ...target, tables: answered.find((party) => party.id === target.id)?.tables ?? target.tables }));
}

/**
 * The change worked out against the day as it is: every party's tables, or why one cannot be placed and the ways out.
 * Nothing is written.
 */
export async function workOut(env: ToolEnv, changes: PartyChange[]): Promise<Outcome> {
  const read = await readParties(env, changes);
  if ("ok" in read) return read;
  const named = await namedTables(env, changes, read.catalog);
  if (!(named instanceof Map)) return named;
  const targets = targetsOf(changes, read, named);
  if (!(targets instanceof Map)) return targets;
  const date = read.parties[0]?.date ?? "";
  const others = await othersOf(env, date, new Set(targets.keys()));
  if (!Array.isArray(others)) return others;
  const pinnedOthers = others.map((party) => ({ id: party.id, expectedVersion: party.version, tables: party.tables, pinned: true }));
  const wanted = [...targets.values()];
  const suggested = await check(env, date, "suggest", [...wanted.map((target) => ({ ...asPlan(target), pinned: target.named })), ...pinnedOthers]);
  if (!suggested.ok) return refuse(suggested.code, "The restaurant's seating could not be worked out.");
  const plan = placed(wanted.map(({ named: _named, ...target }) => target), suggested.data);
  // The same plan checked as it would be written, with nobody else held in place: what is left and every way out.
  const checked = await check(env, date, "check", plan.map(asPlan));
  if (!checked.ok) return refuse(checked.code, "The restaurant's seating could not be worked out.");
  return judged({ read, date, plan, problems: list(record(checked.data).problems).map((raw) => record(raw) as unknown as Problem) });
}

function judged({ read, date, plan, problems }: { read: Read; date: string; plan: PlanChange[]; problems: Problem[] }): Outcome {
  const { names } = namer(read.catalog);
  const byId = new Map(read.parties.map((party) => [party.id, party]));
  const rows: ChangeRow[] = [];
  const unplaced: Unplaced[] = [];
  for (const target of plan) {
    const party = byId.get(target.id) as Party;
    const problem = problems.find((one) => one.parties.some((ref) => ref.id === target.id));
    const after = placementOf({ ...target, stayMinutes: target.durationMinutes }, names);
    // A party that had a table keeps having one: going without is never chosen for the person.
    if (problem || (target.tables.length === 0 && party.tables.length > 0)) {
      unplaced.push({ reservationId: party.id, guestName: party.guestName, wanted: after, why: whyOf(problem, party.tables.length > 0), waysOut: waysOutOf(problem, byId, names) });
      continue;
    }
    rows.push({ reservationId: party.id, guestName: party.guestName, date, before: placementOf(party, names), after });
  }
  if (unplaced.length) {
    return refuse(
      "cannot_place",
      `${unplaced.length} of ${plan.length} parties cannot be placed as asked, so nothing was proposed. Tell the person who and why, with the ways out, and propose the change again with what they choose. The others can change as asked (canChange).`,
      { unplaced, canChange: rows },
    );
  }
  const changing = rows.filter((row) => JSON.stringify(row.before) !== JSON.stringify(row.after));
  if (changing.length === 0) return refuse("nothing_changes", "These parties are already like this. Tell the person so.");
  const ids = new Set(changing.map((row) => row.reservationId));
  const kept = plan.filter((target) => ids.has(target.id));
  return {
    ok: true,
    date,
    rows: changing,
    plan: kept,
    back: kept.map((target) => {
      const party = byId.get(target.id) as Party;
      return { id: party.id, time: party.time, partySize: party.partySize, durationMinutes: party.stayMinutes, zone: party.zone, tables: party.tables };
    }),
  };
}

/** Whether every party already is as the change asks: an approval sent again finds its own change made. */
async function alreadyMade(env: ToolEnv, changes: PartyChange[]): Promise<boolean> {
  const read = await readParties(env, changes);
  if ("ok" in read) return false;
  const named = await namedTables(env, changes, read.catalog);
  if (!(named instanceof Map)) return false;
  return changes.every((change, index) => {
    const party = read.parties[index] as Party;
    const tables = named.get(party.id);
    return (
      (change.time === undefined || change.time === party.time) &&
      (change.partySize === undefined || change.partySize === party.partySize) &&
      (change.stayMinutes === undefined || change.stayMinutes === party.stayMinutes) &&
      (change.area === undefined || zoneFor(change.area, read.catalog) === party.zone) &&
      (tables === undefined || tables.join("\n") === party.tables.join("\n"))
    );
  });
}

/** Makes the change: all of it in one transaction, or nothing. */
export async function makeChange(env: ToolEnv, changes: PartyChange[], toolCallId: string): Promise<Outcome | { ok: true; already: true }> {
  const worked = await workOut(env, changes);
  if (!worked.ok) {
    return worked.code === "nothing_changes" && (await alreadyMade(env, changes)) ? { ok: true, already: true } : worked;
  }
  const answer = await env.api.post("/seating-plan", toolCallId, { date: worked.date, changes: worked.plan });
  if (!answer.ok) {
    const party = text(record(record(answer.details).party).id);
    const row = worked.rows.find((one) => one.reservationId === party);
    return refuse(answer.code, `Nothing was changed${row ? `: ${row.guestName ?? "a party"} could not be placed (${answer.code})` : ""}. Someone may have changed the day meanwhile; look again before proposing it again.`);
  }
  const versions = new Map(list(record(answer.data).changed).map((raw) => [String(record(raw).id), Number(record(raw).version)]));
  return { ...worked, back: worked.back.map((row) => ({ ...row, expectedVersion: versions.get(row.id) })) };
}

/** One thing wrong with a saved day, in the words the model can say in its own. */
export interface DayProblem {
  parties: { reservationId: string; guestName?: string; time: string; partySize: number; tables: string[] }[];
  why: string;
  waysOut: WayOut[];
}

/**
 * The reservations of a day as they are saved, checked the way the seating plan checks them: which parties have no
 * table or one that does not work, why, and the ways out of each. Nothing is written.
 */
export async function checkDay(env: ToolEnv, date: string, fromTime?: string, toTime?: string) {
  const [catalog, parties] = await Promise.all([env.tableCatalog(), othersOf(env, date, new Set())]);
  if (!Array.isArray(parties)) return parties;
  const { names } = namer(catalog);
  const byId = new Map(parties.map((party) => [party.id, party]));
  // A saved party without a table is asked about as if it were new, so the check looks for a table for it and says
  // what stands in the way; the others are asked about as they are saved.
  const asked = parties.map((party) =>
    party.tables.length === 0
      ? { clientId: party.id, time: party.time, partySize: party.partySize, durationMinutes: party.stayMinutes, ...(party.zone ? { zone: party.zone } : {}) }
      : { id: party.id, expectedVersion: party.version },
  );
  const checked = await check(env, date, "check", asked);
  if (!checked.ok) return refuse(checked.code, "The seating of that day could not be checked.");
  const within = (party: Party) => (!fromTime || party.time >= fromTime) && (!toTime || party.time <= toTime);
  const problems: DayProblem[] = list(record(checked.data).problems)
    .map((raw) => record(raw) as unknown as Problem)
    .map((problem) => {
      const involved = problem.parties.map((ref) => byId.get(ref.id ?? ref.clientId ?? "")).filter((party): party is Party => party !== undefined);
      return {
        parties: involved.map((party) => ({ reservationId: party.id, guestName: party.guestName, time: party.time, partySize: party.partySize, tables: names(party.tables) })),
        why: whyOf(problem, involved.some((party) => party.tables.length > 0)),
        waysOut: waysOutOf(problem, byId, names),
      };
    })
    .filter((problem) => problem.parties.some((party) => within(byId.get(party.reservationId) as Party)));
  const shown = parties.filter(within);
  return {
    ok: true as const,
    date,
    parties: shown.length,
    guests: shown.reduce((sum, party) => sum + party.partySize, 0),
    withoutTable: shown.filter((party) => party.tables.length === 0).length,
    problems,
  };
}
