import type { QueryClient } from "@tanstack/react-query";
import type { FileUIPart } from "ai";
import { dayKey, readDay } from "@/components/seating-plan/use-plan";
import { applySuggestion, readSuggestion } from "@/components/seating-plan/read-suggestion";
import { planWords } from "@/components/seating-plan/words";
import { t } from "@/i18n";
import { api, ApiError, type PlanAnswer, type SeatFirst } from "@/lib/api";
import { todayIso } from "@/lib/date";
import type { GuestList } from "@/lib/guest-list";
import {
  addParties,
  changedRows,
  checkRequest,
  leftDay,
  patchParty,
  planRows,
  refOf,
  resetParty,
  type NewParty,
  type Plan,
  type PlanRow,
} from "@/lib/seating-draft";
import { formatClockTime } from "@/lib/time-format";
import { readUrlParam, setUrlParams, validDate } from "@/lib/url-state";
import { type AddedList, NO_ENTRY, planKey, useSeatingStore } from "@/stores/seating-store";
import { useUiStore } from "@/stores/ui-store";
import { tableId } from "./changes";
import { changedBy, leftToDecide, rulesInForce, UnknownParty, withRules, type RulesInput } from "./seating-rules-tool";

/**
 * The assistant's hands on the seating plan. Each tool does what a button of the worksheet does, through the same
 * functions, on the draft of this device: one call is one step that Undo takes back. Where parties sit and what does
 * not fit is always the engine's answer. Nothing here applies a plan, and no answer carries a guest's contact.
 */

// TODO(assistant): there is no tool to join parties or take a joined party apart; the model has only rules plus
// search. "Seat these two together" has no direct way, so it sets a sharing rule for the whole day (which re-
// searches everything) or says it cannot. Add join and separate tools that call joinParties and separateParty as one
// step.
export const PLAN_TOOLS = ["openSeatingPlan", "readSeatingPlan", "editSeatingPlan", "suggestSeatingPlan", "reportGuestList", "discardSeatingPlan", "setSeatingRules"] as const;
export type PlanTool = (typeof PLAN_TOOLS)[number];
export const isPlanTool = (name: string): name is PlanTool => (PLAN_TOOLS as readonly string[]).includes(name);

/** The inputs, in the shape the server checked them against (`apps/api/src/lib/assistant/plan-tools.ts`). */
interface PartyFields {
  tables?: string[];
  stayMinutes?: number;
  keepAtTable?: boolean;
}
interface EditInput {
  date: string;
  add?: ({ name: string; guests: number; time: string; note?: string; another?: boolean } & PartyFields)[];
  change?: ({ partyId: string; time?: string; guests?: number } & PartyFields)[];
  remove?: string[];
}

export interface PlanContext {
  venueId: string;
  queryClient: QueryClient;
  /** Whether the conversation that asked is over. A call that was still reading then changes nothing. */
  closed?: () => boolean;
  /** The files of the person's latest message with files, and the model chosen: the list of `fromAttachments`. */
  attachments?: () => { files: FileUIPart[]; model?: string };
  /** The person has something to do on the screen, which the chat covers on a phone; and they are done with it. */
  leaveChat?: () => void;
  returnToChat?: () => void;
}
type Context = PlanContext;

/** A call the plan cannot follow. The assistant reads the code and says it in its own words. */
class Refused extends Error {
  constructor(
    readonly code: string,
    readonly about?: string,
  ) {
    super(code);
  }
}

const openDate = () => {
  const date = readUrlParam("plan");
  return validDate(date) ? date : null;
};

/** The day's data as the worksheet has it, read again so an answer never rests on an old screen. */
async function dayOf({ venueId, queryClient, closed }: Context, date: string) {
  const [day, { tables }, config] = await Promise.all([
    queryClient.fetchQuery({ queryKey: dayKey(venueId, date), queryFn: () => readDay(venueId, date), staleTime: 0 }),
    queryClient.fetchQuery({ queryKey: ["tables", venueId], queryFn: () => api.listTables(venueId) }),
    queryClient.fetchQuery({ queryKey: ["config", venueId], queryFn: () => api.getConfig(venueId) }),
  ]);
  const stored = day.reservations.filter((row) => row.date === date);
  const gone = await Promise.allSettled(leftDay(entryOf(venueId, date).plan, stored).map((id) => api.getReservation(venueId, id)));
  if (closed?.()) throw new Refused("conversation_closed");
  const left = gone.flatMap((read) => (read.status === "fulfilled" ? [read.value] : []));
  return { tables, rowsOf: (plan: Plan) => planRows(plan, stored, config.turnTimes, left) };
}
type Day = Awaited<ReturnType<typeof dayOf>>;

const entryOf = (venueId: string, date: string) => useSeatingStore.getState().entries[planKey(venueId, date)] ?? NO_ENTRY;

/** A plan that was sent and not answered is settled by the person first. */
function unlocked(venueId: string, date: string) {
  const entry = entryOf(venueId, date);
  if (entry.sent) throw new Refused("plan_sent_and_not_confirmed");
  return entry;
}

const wordsFor = (rows: PlanRow[], tables: Day["tables"]) =>
  planWords(rows, tables, t, (time) => formatClockTime(time, useUiStore.getState().timeFormat));

type Words = ReturnType<typeof wordsFor>;
type TableName = (id: string) => string;

/** The parties a colleague changed or took off the day, told from the day itself. */
function changedMeanwhile(rows: PlanRow[], words: Words) {
  // As on the worksheet: what a colleague changed is told from the day itself, which also knows who has left it.
  const elsewhere = rows.flatMap((row) => (row.elsewhere ? [{ ...row, elsewhere: row.elsewhere }] : []));
  return elsewhere.map((row) => ({
    partyId: row.ref,
    name: words.name(row.ref),
    noLongerThisDay: row.elsewhere === "gone",
    detail: t(`seating.elsewhere.${row.elsewhere}`),
  }));
}

/** What does not fit, and each way out of it, in the engine's words. */
function problemList(problems: PlanAnswer["problems"], rows: PlanRow[], words: Words, tableName: TableName) {
  return problems.map((problem) => {
    const refs = problem.parties.map(refOf);
    return {
      kind: problem.kind,
      parties: refs.map((ref) => ({ partyId: ref, name: words.name(ref), time: rows.find((row) => row.ref === ref)?.time })),
      detail: words.problem(problem) ?? undefined,
      waysOut: problem.fixes.map((fix) => ({
        does: words.fix(fix, refs[0] ?? ""),
        ...(fix.edits.some((edit) => edit.time !== undefined && edit.time !== rows.find((row) => row.ref === refOf(edit))?.time)
          ? { changesArrivalTime: true }
          : {}),
        change: fix.edits.map((edit) => ({
          partyId: refOf(edit),
          tables: edit.tables?.map(tableName),
          time: edit.time,
          stayMinutes: edit.durationMinutes,
        })),
      })),
    };
  });
}

/** Every party of the plan as the worksheet shows it. */
function partyList(rows: PlanRow[], tableName: TableName) {
  return rows.map((row) => ({
    partyId: row.ref,
    name: row.name,
    time: row.time,
    guests: row.partySize,
    tables: row.tables.map(tableName),
    stayMinutes: row.stay,
    note: row.note || undefined,
    keptAtTable: row.pinned || undefined,
    joinedFrom: row.members.length ? row.members.map((member) => member.name) : undefined,
    seated: row.seated || undefined,
    isNew: !row.stored || undefined,
    noLongerThisDay: row.elsewhere === "gone" || undefined,
    changed: row.changed.length ? row.changed : undefined,
  }));
}

/** What the plan holds and what is left to settle, as the engine sees it now. */
async function stateOf({ venueId }: Context, date: string, day: Day, parties: boolean) {
  const { plan, seatFirst } = entryOf(venueId, date);
  const rows = day.rowsOf(plan);
  const answer = await api.checkSeatingPlan(venueId, checkRequest(plan, rows, date, "check", seatFirst));
  const words = wordsFor(rows, day.tables);
  const tableName = (id: string) => day.tables.find((table) => table.id === id)?.name ?? id;
  const present = rows.filter((row) => row.elsewhere !== "gone");
  const meanwhile = changedMeanwhile(rows, words);
  const problems = answer.problems.filter((problem) => problem.kind !== "reservation_changed");
  return {
    ok: true as const,
    date,
    parties: present.length,
    guests: present.reduce((sum, row) => sum + row.partySize, 0),
    changes: changedRows(rows).length,
    seatFirst,
    // The person's instructions in force, by the same party ids as the list.
    rules: rulesInForce(plan.rules, words.name),
    toSettle: problems.length + meanwhile.length,
    changedMeanwhile: meanwhile,
    problems: problemList(problems, rows, words, tableName),
    ...(parties ? { list: partyList(rows, tableName) } : {}),
  };
}

function tableIds(values: string[], tables: Day["tables"]): string[] {
  return [
    ...new Set(
      values.map((value) => {
        const id = tableId(value, tables);
        if (!tables.some((table) => table.id === id)) throw new Refused("table_not_found", value);
        return id;
      }),
    ),
  ];
}

/** Takes each party of the call off the plan. A booked party cannot be taken off, unless it has left the day. */
function removeParties(plan: Plan, input: EditInput, rowOf: (ref: string) => PlanRow): Plan {
  let next = plan;
  for (const ref of input.remove ?? []) {
    const row = rowOf(ref);
    if (row.stored && row.elsewhere !== "gone") throw new Refused("booked_party_cannot_be_removed", row.name);
    next = resetParty(next, ref);
  }
  return next;
}

/** What one party of the call changes of its row. */
function partyPatch(change: NonNullable<EditInput["change"]>[number], row: PlanRow, day: Day) {
  const { tables, time, guests, stayMinutes, keepAtTable } = change;
  if (row.elsewhere) throw new Refused("changed_by_a_colleague", row.name);
  if (row.seated && time !== undefined && time !== row.time) throw new Refused("seated_party_keeps_its_time", row.name);
  return {
    // TODO(assistant): a table set here is not kept unless keepAtTable is true, while choosing a table in the party
    // sheet always keeps it (pinned: tables.length > 0). A party the person pinned at T2 and the assistant moves
    // comes out unpinned, so the next Suggest moves it again, against the header's "does what a button does".
    // Default to keeping when a person asked for that table.
    ...(tables ? { tables: tableIds(tables, day.tables), pinned: keepAtTable ?? false } : {}),
    ...(!tables && keepAtTable !== undefined ? { pinned: keepAtTable } : {}),
    ...(time ? { time } : {}),
    ...(guests ? { partySize: guests } : {}),
    ...(stayMinutes ? { stay: stayMinutes } : {}),
  };
}

/** A party of the call that is not on the plan yet. */
function newParty({ name, guests, time, note, tables, stayMinutes, keepAtTable }: NonNullable<EditInput["add"]>[number], day: Day): NewParty {
  const ids = tableIds(tables ?? [], day.tables);
  return {
    clientId: crypto.randomUUID(),
    name,
    ...(note ? { note } : {}),
    time,
    partySize: guests,
    ...(stayMinutes ? { stay: stayMinutes } : {}),
    tables: ids,
    ...(keepAtTable && ids.length ? { pinned: true as const } : {}),
  };
}

/** The whole call as one step, or none of it. */
// TODO(assistant): one refused item undoes the whole call and the answer is only { ok: false, code, about }. Twelve
// changes with one unknown table leave the plan as it was, but the model is not told that nothing was applied nor
// which entry failed, so it retries everything or reports a partial change. Say nothing was changed, name the
// failing entry, and let the model send the rest.
function edited(plan: Plan, input: EditInput, day: Day): Plan {
  let next = plan;
  const rowOf = (ref: string) => {
    const row = day.rowsOf(next).find((one) => one.ref === ref);
    if (!row) throw new Refused("party_not_found", ref);
    return row;
  };
  next = removeParties(next, input, rowOf);
  for (const change of input.change ?? []) {
    const row = rowOf(change.partyId);
    next = patchParty(next, row, partyPatch(change, row, day));
  }
  const added = notThereYet(input.add ?? [], day.rowsOf(next)).map((party) => newParty(party, day));
  return added.length ? addParties(next, added) : next;
}

type Asked = NonNullable<EditInput["add"]>[number];
const plain = (value: string) => value.trim().toLocaleLowerCase().replace(/\s+/g, " ");
const sameAs = (asked: Asked) => (row: { name: string; time: string; partySize: number }) =>
  plain(asked.name) !== "" && plain(row.name) === plain(asked.name) && row.time === asked.time && row.partySize === asked.guests;

/**
 * The parties asked for that the day does not hold yet, so asking for the same parties again adds none twice. One the
 * day already has, by name, time and guests, is added only when the call says it is another party (`another`).
 */
function notThereYet(asked: Asked[], rows: PlanRow[]): Asked[] {
  const present = rows.filter((row) => row.elsewhere !== "gone");
  const kept: Asked[] = [];
  for (const party of asked) {
    const there = present.some(sameAs(party)) || kept.some((one) => sameAs(party)({ name: one.name, time: one.time, partySize: one.guests }));
    if (party.another || !there) kept.push(party);
  }
  return kept;
}

/** The names of the parties a call asked to add that were on the day already, and so were left as they are. */
function leftOut(input: EditInput, before: PlanRow[]): string[] {
  const kept = new Set(notThereYet(input.add ?? [], before));
  return (input.add ?? []).filter((party) => !kept.has(party)).map((party) => party.name);
}

function openable(date: string) {
  if (!validDate(date)) throw new Refused("not_a_date", date);
  if (date < todayIso()) throw new Refused("day_is_over");
  if (openDate() !== date) setUrlParams({ plan: date });
}

/** The day a call is about, which has to be the one on screen: the person may have gone to another one meanwhile. */
function planned(input: unknown): string {
  const open = openDate();
  if (!open) throw new Refused("no_plan_is_open");
  if ((input as { date?: string }).date !== open) throw new Refused("another_day_is_open", open);
  return open;
}

async function openPlan(context: Context, input: unknown): Promise<object> {
  const { date } = input as { date: string };
  openable(date);
  return stateOf(context, date, await dayOf(context, date), false);
}

async function readPlan(context: Context, input: unknown): Promise<object> {
  const date = planned(input);
  return stateOf(context, date, await dayOf(context, date), true);
}

async function editPlan(context: Context, input: unknown): Promise<object> {
  const { venueId } = context;
  const date = planned(input);
  const day = await dayOf(context, date);
  const asked = unlocked(venueId, date);
  const already = leftOut(input as EditInput, day.rowsOf(asked.plan));
  useSeatingStore.getState().edit(planKey(venueId, date), (plan) => edited(plan, input as EditInput, day));
  // TODO(assistant): the "after" rows of changedBy are read after the awaited engine check (the same in
  // suggestPlan), so a join or time change the person makes while it answers is told to the model as the assistant's
  // own. Read the rows right after the edit, before awaiting.
  const state = { ...(await stateOf(context, date, day, false)), ...changedBy(day.rowsOf(asked.plan), day.rowsOf(entryOf(venueId, date).plan)) };
  return already.length > 0 ? { ...state, alreadyOnTheDayAndNotAddedAgain: already } : state;
}

async function suggestPlan(context: Context, input: unknown, step?: string): Promise<object> {
  const { venueId } = context;
  const store = useSeatingStore.getState();
  const date = planned(input);
  const { seatFirst } = input as { seatFirst?: SeatFirst };
  const key = planKey(venueId, date);
  const day = await dayOf(context, date);
  const asked = unlocked(venueId, date);
  const rows = day.rowsOf(asked.plan);
  const first = seatFirst ?? asked.seatFirst;
  const answer: PlanAnswer = await api.checkSeatingPlan(venueId, checkRequest(asked.plan, rows, date, "suggest", first));
  if (context.closed?.()) throw new Refused("conversation_closed");
  // The person went on working meanwhile: this answer is about a plan that is no longer there.
  if (unlocked(venueId, date).plan !== asked.plan) throw new Refused("plan_changed_meanwhile");
  const read = readSuggestion(answer, rows);
  const { moves, moved, seated } = read;
  if (first !== asked.seatFirst) store.setSeatFirst(key, first);
  store.edit(key, (plan) => applySuggestion(plan, rows, read), step);
  const words = wordsFor(rows, day.tables);
  return {
    ...(await stateOf(context, date, day, false)),
    ...changedBy(rows, day.rowsOf(entryOf(venueId, date).plan)),
    moved,
    newlySeated: seated,
    moves: moves.map(({ row, tables }) => ({ name: words.name(row.ref), time: row.time, from: words.at(row.tables), to: words.at(tables) })),
    ...leftToDecide(read, words.name),
  };
}

/** Record the person's instructions on the plan, then find tables again with them. */
async function setRulesPlan(context: Context, input: unknown): Promise<object> {
  const { venueId } = context;
  const date = planned(input);
  const day = await dayOf(context, date);
  const before = day.rowsOf(unlocked(venueId, date).plan);
  try {
    useSeatingStore.getState().edit(planKey(venueId, date), (plan) => withRules(plan, input as RulesInput, day.rowsOf(plan)));
  } catch (error) {
    if (error instanceof UnknownParty) throw new Refused("party_not_found", error.ref);
    throw error;
  }
  // TODO(assistant): the rules are already in the plan here. If this search refuses or fails
  // (plan_changed_meanwhile, an ApiError) the model is told ok: false for a call that did change the plan; and the
  // rules and the search are two undo steps (no shared step id), against "one call is one step". Answer that the
  // rules were recorded, and share one step.
  const seated = await suggestPlan(context, { date });
  return { ...seated, ...changedBy(before, day.rowsOf(entryOf(venueId, date).plan)) };
}

/**
 * The parties of the files the person attached, as the server read them: the chat already had them read, so this asks
 * for what is kept and no model reads them again.
 */
async function attachedList({ venueId, attachments }: Context): Promise<GuestList> {
  const attached = attachments?.();
  if (!attached?.files.length) throw new Refused("no_parties_read");
  return api.readGuestList(venueId, attached);
}

async function reportList(context: Context, input: unknown): Promise<object> {
  const { venueId } = context;
  const store = useSeatingStore.getState();
  const { forDate, fromAttachments, rows, ...given } = input as Partial<GuestList> & { forDate?: string; fromAttachments?: boolean };
  const read = fromAttachments && !rows?.length ? await attachedList(context) : null;
  if (context.closed?.()) throw new Refused("conversation_closed");
  const list: GuestList = { ...read, ...given, rows: read?.rows ?? rows ?? [] };
  const date = forDate ?? openDate() ?? list.date;
  if (!date) throw new Refused("which_day");
  if (list.rows.length === 0) throw new Refused("no_parties_read");
  // A list on the screen is kept until the person has finished with it: another one would take its place.
  const open = openDate();
  if (open && store.list?.key === planKey(venueId, open)) throw new Refused("a_list_is_being_checked");
  unlocked(venueId, date);
  openable(date);
  // The person checks the list on the screen. The chat waits for them, and then says where the plan stands.
  const added = await new Promise<AddedList | null>((answer) => {
    store.showList({ key: planKey(venueId, date), list, answer });
    context.leaveChat?.();
  });
  if (context.closed?.()) throw new Refused("conversation_closed");
  context.returnToChat?.();
  if (!added) throw new Refused("the_person_closed_the_list_and_added_none");
  // They may have moved the list to the day it states.
  const day = openDate() ?? date;
  try {
    return { ...(await suggestPlan(context, { date: day }, added.step)), addedToThePlan: added.count };
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return { ok: true, date: day, addedToThePlan: added.count, tablesNotLookedFor: error.code };
  }
}

/** Throw away what this device keeps unsaved for a range of days of this restaurant; with no ends, for every day. */
function discardPlan({ venueId }: Context, input: unknown): object {
  const { dateFrom, dateTo } = input as { dateFrom?: string; dateTo?: string };
  const store = useSeatingStore.getState();
  const ofVenue = planKey(venueId, "");
  // ISO dates compare as text.
  const days = Object.keys(store.entries)
    .filter((key) => key.startsWith(ofVenue))
    .map((key) => key.slice(ofVenue.length))
    .filter((day) => (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo));
  // TODO(assistant): no confirmation and no undo. With no dates it throws away every unsaved day of the restaurant,
  // including a plan waiting on an unknown save (see `discard` in seating-store.ts), and the person cannot take it
  // back. Skip days that are sent, and say which days were kept.
  for (const day of days) store.discard(planKey(venueId, day));
  return { ok: true, discarded: days.sort() };
}

async function run(name: PlanTool, input: unknown, context: Context): Promise<object> {
  switch (name) {
    case "openSeatingPlan":
      return openPlan(context, input);
    case "readSeatingPlan":
      return readPlan(context, input);
    case "editSeatingPlan":
      return editPlan(context, input);
    case "suggestSeatingPlan":
      return suggestPlan(context, input);
    case "reportGuestList":
      return reportList(context, input);
    case "discardSeatingPlan":
      return discardPlan(context, input);
    case "setSeatingRules":
      return setRulesPlan(context, input);
  }
}

/** Run a call and answer it. A refusal is an answer too: the assistant explains it and goes on. */
export async function runPlanTool(name: PlanTool, input: unknown, context: Context): Promise<object> {
  try {
    return await run(name, input, context);
  } catch (error) {
    if (error instanceof Refused) return { ok: false, code: error.code, about: error.about };
    // TODO(assistant): any other error (a bug in a tool, a store or parse failure) is answered as "transient" and
    // logged nowhere, so the model retries what will never work and nobody sees the cause. Log it and answer a code
    // that says the tool itself failed.
    return { ok: false, code: error instanceof ApiError ? error.code : "transient" };
  }
}
