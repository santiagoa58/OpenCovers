import { z } from "zod";
import type { Joined, PlanApply, PlanCheck, PlanFields, PlanFix, PlanPartyRef, Reservation, SeatFirst } from "@/lib/api";
import { bookingMinutes } from "@/lib/planning-conflicts";

/**
 * A seating plan that is not real yet: what the person changed on one day, and nothing about the parties they left
 * alone. The engine says whether it fits (`seating-plan/check`) and makes it real (`seating-plan`); this file only
 * keeps the edits and lays them over the stored day.
 */

export const STAY_MIN = 15;
export const STAY_MAX = 480;

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const partySize = z.number().int().positive();
const stay = z.number().int().min(STAY_MIN).max(STAY_MAX);
const tables = z.array(z.string().min(1));

/** The edits of a party that is already booked. It is kept by id only: no name or contact is written to the device. */
const editSchema = z.strictObject({
  /** The version of the reservation these edits were made on. */
  version: z.number().int().positive(),
  tables: tables.optional(),
  partySize: partySize.optional(),
  time: time.optional(),
  stay: stay.optional(),
  pinned: z.literal(true).optional(),
});

const memberSchema = z.strictObject({
  clientId: z.string().min(1).max(100),
  name: z.string().max(200),
  contact: z.string().max(320).optional(),
  note: z.string().max(500).optional(),
  time,
  partySize,
  /** Left out, the venue's usual stay for the party size. */
  stay: stay.optional(),
  /** A reservation that was already saved, by its id as `clientId`, at this version: saving the joined party replaces it. */
  version: z.number().int().positive().optional(),
});

const newPartySchema = memberSchema.omit({ version: true }).extend({
  tables,
  pinned: z.literal(true).optional(),
  /**
   * The parties joined into this one, as each was added (ADR-0035). They stay on the device until the plan is saved,
   * so the person can take the party apart again; the reservation that is saved is one party.
   */
  members: z.array(memberSchema).min(2).optional(),
  /** The person joined these parties themselves, so a change of the seating rules leaves them together. */
  byHand: z.literal(true).optional(),
});

/**
 * The person's seating instructions for the day (ADR-0035), by the parties' refs. They belong to the plan: Undo takes
 * them back, and they go with it when it is saved or discarded.
 */
const rulesSchema = z.strictObject({
  /** Parties of at most this many guests may share a table with each other: 1 is people coming alone. */
  shareUpTo: z.union([z.number().int().min(1).max(1000), z.literal("any")]).optional(),
  /** Parties that may share a table with each other, whatever their size. */
  shareSets: z.array(z.array(z.string()).min(2)).optional(),
  /** Pairs never at one table. */
  keepApart: z.array(z.tuple([z.string(), z.string()])).optional(),
  /** Parties of this many guests or more get tables first. Left out, the restaurant's usual 3. */
  firstFrom: z.number().int().min(2).max(1000).optional(),
  /**
   * Whether arrival times may be changed to seat the day, and to which: `any` earlier or later, `later` only after the
   * party's own. Left out, nobody's time changes unless a person asks for it; the worksheet still offers earlier and
   * later times as ways out, for the person to choose.
   */
  otherTimes: z.enum(["any", "later"]).optional(),
});

export const planSchema = z.strictObject({
  edits: z.record(z.string(), editSchema),
  added: z.array(newPartySchema),
  rules: rulesSchema.optional(),
  /**
   * Saved joined parties the plan took apart, by id, each at the version it was read: saving replaces each by the
   * parties it was joined from, which are in `added`.
   */
  split: z.record(z.string(), z.number().int().positive()).optional(),
});

export type SeatingRules = z.infer<typeof rulesSchema>;
/** Parties of this many guests or more get tables first, unless the person says otherwise: the owner's number. */
export const FIRST_FROM = 3;

export type PartyEdit = z.infer<typeof editSchema>;
export type NewParty = z.infer<typeof newPartySchema>;
/** One of the parties a joined party is made of. */
export type Member = z.infer<typeof memberSchema>;
export type Plan = z.infer<typeof planSchema>;

export const EMPTY_PLAN: Plan = { edits: {}, added: [] };
const hasRules = (rules: SeatingRules | undefined) =>
  rules !== undefined &&
  (rules.shareUpTo !== undefined || (rules.shareSets?.length ?? 0) > 0 || (rules.keepApart?.length ?? 0) > 0 || rules.firstFrom !== undefined || rules.otherTimes !== undefined);
export const isEmptyPlan = (plan: Plan) => plan.added.length === 0 && Object.keys(plan.edits).length === 0 && !hasRules(plan.rules);

/** What a person, a fix or a suggestion sets on a party. */
export interface PartyPatch {
  tables?: string[];
  partySize?: number;
  time?: string;
  stay?: number;
  pinned?: boolean;
  name?: string;
  contact?: string;
  note?: string;
}

export interface PlanRow {
  /** The reservation's id, or the plan's own id of a new party. */
  ref: string;
  stored: Reservation | null;
  name: string;
  contact: string;
  note: string;
  time: string;
  partySize: number;
  stay: number;
  tables: string[];
  pinned: boolean;
  seated: boolean;
  /** The parties joined into this one; empty for a party of its own (ADR-0035). */
  members: Member[];
  /** A person joined them, so a change of the seating rules leaves them together. */
  byHand: boolean;
  /** Which of its fields the plan changes. Empty for a new party: all of it is new. */
  changed: ("tables" | "partySize" | "time" | "stay")[];
  /** Somebody else changed the reservation after the plan read it, or it is no longer on this day. */
  elsewhere: "changed" | "gone" | null;
}

type TurnTimes = { upTo: number; minutes: number }[] | undefined;

export const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
export const sameTables = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join("\n") === [...b].sort().join("\n");
const isActive = (row: Reservation) => row.status === "booked" || row.status === "seated";
const hasChanges = (edit: PartyEdit) =>
  edit.tables !== undefined || edit.partySize !== undefined || edit.time !== undefined || edit.stay !== undefined;

const storedStay = (row: Reservation, turnTimes: TurnTimes) => row.durationMinutes || bookingMinutes(turnTimes, row.partySize);

/** The saved reservations the plan replaces: one that became part of a joined party, and a joined one it took apart (ADR-0035). */
export const replacedBy = (plan: Plan): { id: string; expectedVersion: number }[] => [
  ...plan.added.flatMap((party) => (party.members ?? []).flatMap((member) => (member.version ? [{ id: member.clientId, expectedVersion: member.version }] : []))),
  ...Object.entries(plan.split ?? {}).map(([id, expectedVersion]) => ({ id, expectedVersion })),
];

/** The parties the plan changes whose reservation is no longer on the day: a colleague moved it to another one. */
export function leftDay(plan: Plan, day: Reservation[]): string[] {
  const here = new Set(day.map((row) => row.id));
  return Object.entries(plan.edits).flatMap(([id, edit]) => (hasChanges(edit) && !here.has(id) ? [id] : []));
}

/**
 * Every party of the day as the plan leaves it, by arrival. `left` are the reservations of `leftDay`, read one by one.
 * Their edits stay in view until the person drops them, also while the reservation itself is not read.
 */
export function planRows(plan: Plan, day: Reservation[], turnTimes: TurnTimes, left: Reservation[] = []): PlanRow[] {
  const rows: PlanRow[] = leftDay(plan, day).map((id) => goneRow(id, plan, turnTimes, left));
  const replaced = new Set(replacedBy(plan).map((party) => party.id));
  for (const stored of day) {
    // It is one of the parties a joined party of the plan is made of.
    if (replaced.has(stored.id)) continue;
    const edit = plan.edits[stored.id];
    // A booking that was cancelled or finished stays in view only while the plan still wants to change it.
    if (!isActive(stored) && !(edit && hasChanges(edit))) continue;
    rows.push(storedRow(stored, edit, turnTimes));
  }
  for (const party of plan.added) rows.push(addedRow(party, turnTimes));
  return rows.sort((a, b) => a.time.localeCompare(b.time) || a.name.localeCompare(b.name) || a.ref.localeCompare(b.ref));
}

/** A party the plan changes whose reservation moved to another day. `left` has it when it was read. */
function goneRow(id: string, plan: Plan, turnTimes: TurnTimes, left: Reservation[]): PlanRow {
  const stored = left.find((row) => row.id === id) ?? null;
  const edit = plan.edits[id];
  return {
    ref: id,
    stored: stored ?? ({ id, version: edit?.version ?? 1, status: "cancelled", guest: {} } as Reservation),
    name: stored?.guest.name ?? "",
    contact: "",
    note: "",
    time: edit?.time ?? stored?.time ?? "",
    partySize: edit?.partySize ?? stored?.partySize ?? 0,
    stay: edit?.stay ?? (stored ? storedStay(stored, turnTimes) : 0),
    tables: edit?.tables ?? [],
    pinned: false,
    seated: false,
    members: [],
    byHand: false,
    changed: [],
    elsewhere: "gone",
  };
}

/** Whether somebody else changed the reservation behind the plan's back, or took it off the day. */
function elsewhereOf(stored: Reservation, edit: PartyEdit | undefined): PlanRow["elsewhere"] {
  if (!isActive(stored)) return "gone";
  return edit && hasChanges(edit) && edit.version !== stored.version ? "changed" : null;
}

/** A reservation of the day, with the plan's edit on top of it. */
function storedRow(stored: Reservation, edit: PartyEdit | undefined, turnTimes: TurnTimes): PlanRow {
  const before = {
    tables: stored.tables ?? [],
    partySize: stored.partySize,
    time: stored.time,
    stay: storedStay(stored, turnTimes),
  };
  const now = {
    tables: edit?.tables ?? before.tables,
    partySize: edit?.partySize ?? before.partySize,
    time: edit?.time ?? before.time,
    stay: edit?.stay ?? before.stay,
  };
  const changed: PlanRow["changed"] = [];
  if (!sameTables(now.tables, before.tables)) changed.push("tables");
  if (now.partySize !== before.partySize) changed.push("partySize");
  if (now.time !== before.time) changed.push("time");
  if (now.stay !== before.stay) changed.push("stay");
  return {
    ref: stored.id,
    stored,
    name: stored.guest.name ?? "",
    contact: stored.guest.contact ?? "",
    note: stored.commentary ?? "",
    ...now,
    pinned: edit?.pinned === true,
    seated: stored.status === "seated",
    members: (stored.joined?.members ?? []).map((member, index) => ({
      clientId: `${stored.id}/${index + 1}`,
      name: member.name,
      ...(member.contact ? { contact: member.contact } : {}),
      time: now.time,
      partySize: member.partySize,
      ...(member.commentary ? { note: member.commentary } : {}),
      ...(member.durationMinutes ? { stay: member.durationMinutes } : {}),
    })),
    byHand: stored.joined?.byHand === true,
    changed,
    elsewhere: elsewhereOf(stored, edit),
  };
}

/** A party that only exists in the plan. */
function addedRow(party: NewParty, turnTimes: TurnTimes): PlanRow {
  return {
    ref: party.clientId,
    stored: null,
    name: party.name,
    contact: party.contact ?? "",
    note: party.note ?? "",
    time: party.time,
    partySize: party.partySize,
    stay: party.stay ?? bookingMinutes(turnTimes, party.partySize),
    tables: party.tables,
    pinned: party.pinned === true,
    seated: false,
    members: party.members ?? [],
    byHand: party.byHand === true,
    changed: [],
    elsewhere: null,
  };
}

/** Parties the plan changes or adds. A party that is only kept at its table is not a change. */
export const changedRows = (rows: PlanRow[]) => rows.filter((row) => !row.stored || row.changed.length > 0);

/** The same count without the day at hand, for a list of unfinished plans. */
export const countChanges = (plan: Plan) => plan.added.length + Object.values(plan.edits).filter(hasChanges).length;

/** The plan with one party changed. A value that is back where it is stored is no longer an edit. */
export function patchParty(plan: Plan, row: PlanRow, patch: PartyPatch): Plan {
  const pinned = patch.pinned ?? row.pinned;
  const seats = patch.tables ?? row.tables;
  // Nothing to keep when there is no table.
  const keep = pinned && seats.length > 0 ? { pinned: true as const } : {};
  // TODO(seating-plan): guests, time and stay of a joined party change only the party, never its members (new:
  // patchAdded; saved: stored.joined.members). Change 4 guests to 5 and press Separate and the members come back
  // adding up to 4, at their old times, so a person's correction is lost. Rescale or update the members, or say that
  // Separate restores what was joined.
  if (!row.stored) return patchAdded(plan, row, patch, seats, keep);
  return patchStored(plan, row, row.stored, patch, seats, keep);
}

function patchAdded(plan: Plan, row: PlanRow, patch: PartyPatch, seats: string[], keep: { pinned?: true }): Plan {
  const added = plan.added.map((party) => {
    if (party.clientId !== row.ref) return party;
    const { pinned: _pinned, ...before } = party;
    const { pinned: _asked, ...fields } = patch;
    return { ...before, ...fields, tables: seats, ...keep };
  });
  return { ...plan, added };
}

/** The stay an edit holds: none when it was not touched or is back at the stored one. */
function stayEdit(edit: PartyEdit | undefined, patch: PartyPatch, stay: number, stored: Reservation): { stay?: number } {
  // `row.stay` without an edit is the stored one, whatever the venue's usual stay says today.
  if (patch.stay === undefined && edit?.stay === undefined) return {};
  return stay === stored.durationMinutes ? {} : { stay };
}

function patchStored(plan: Plan, row: PlanRow, stored: Reservation, patch: PartyPatch, seats: string[], keep: { pinned?: true }): Plan {
  const { [stored.id]: edit, ...others } = plan.edits;
  const next = {
    tables: seats,
    partySize: patch.partySize ?? row.partySize,
    time: patch.time ?? row.time,
    stay: patch.stay ?? row.stay,
  };
  const kept: PartyEdit = {
    version: edit && hasChanges(edit) ? edit.version : stored.version,
    ...(sameTables(next.tables, stored.tables ?? []) ? {} : { tables: next.tables }),
    ...(next.partySize === stored.partySize ? {} : { partySize: next.partySize }),
    ...(next.time === stored.time ? {} : { time: next.time }),
    ...stayEdit(edit, patch, next.stay, stored),
    ...keep,
  };
  return {
    ...plan,
    edits: hasChanges(kept) || kept.pinned ? { ...others, [stored.id]: kept } : others,
  };
}

/** The plan with its instructions changed, as one step. Empty instructions leave the plan without any. */
export function setRules(plan: Plan, change: (rules: SeatingRules) => SeatingRules): Plan {
  const { shareSets, keepApart, ...others } = change(plan.rules ?? {});
  const rules: SeatingRules = { ...others, ...(shareSets?.length ? { shareSets } : {}), ...(keepApart?.length ? { keepApart } : {}) };
  const { rules: _old, ...rest } = plan;
  return hasRules(rules) ? { ...rest, rules } : rest;
}

export const addParties = (plan: Plan, parties: NewParty[]): Plan => ({
  ...plan,
  added: [...plan.added, ...parties],
});

/** A party as it is stored; a new one leaves the plan. */
export function resetParty(plan: Plan, ref: string): Plan {
  const { [ref]: _edit, ...edits } = plan.edits;
  return { ...plan, edits, added: plan.added.filter((party) => party.clientId !== ref) };
}

/** Keep the plan's edits on top of what somebody else changed. */
export function keepEdit(plan: Plan, row: PlanRow): Plan {
  const edit = plan.edits[row.ref];
  if (!edit || !row.stored) return plan;
  return patchParty(
    {
      ...plan,
      edits: {
        ...plan.edits,
        [row.ref]: { ...edit, version: row.stored.version },
      },
    },
    row,
    {},
  );
}

export const refOf = (party: PlanPartyRef) => ("id" in party ? party.id : party.clientId);

/** A fix or a suggestion, as one step. It pins nobody: only a table a person chose is kept. */
export function applyEdits(plan: Plan, rows: PlanRow[], edits: PlanFix["edits"]): Plan {
  const byRef = new Map(rows.map((row) => [row.ref, row]));
  return edits.reduce((next, edit) => {
    const row = byRef.get(refOf(edit));
    if (!row) return next;
    return patchParty(next, row, {
      ...(edit.tables && !sameTables(edit.tables, row.tables) ? { tables: edit.tables, pinned: false } : {}),
      ...(edit.time ? { time: edit.time } : {}),
      ...(edit.durationMinutes ? { stay: edit.durationMinutes } : {}),
    });
  }, plan);
}

/** The instructions as the engine reads them, about the parties still on the plan. */
function rulesRequest(rules: SeatingRules | undefined, rows: PlanRow[]): NonNullable<PlanCheck["rules"]> {
  const byRef = new Map(rows.filter((row) => row.elsewhere !== "gone").map((row) => [row.ref, row]));
  // TODO(seating-plan): a rule that names a member of a joined party is dropped from the request without a word,
  // because only the joined party's own ref (joined-<ref>) is a row. Keep Ana apart from Marta, then join Ana with
  // Luis by hand: the rule no longer reaches the engine (and joinableWith checks the joined ref), yet the worksheet
  // still lists it. Map a member's ref to the party that holds it.
  const named = (refs: readonly string[]): PlanPartyRef[] =>
    refs.flatMap((ref) => {
      const row = byRef.get(ref);
      if (!row) return [];
      return [row.stored ? { id: ref } : { clientId: ref }];
    });
  const sets = (rules?.shareSets ?? []).map(named).filter((set) => set.length >= 2);
  const pairs = (rules?.keepApart ?? []).map(named).flatMap((pair) => (pair.length === 2 ? [[pair[0], pair[1]] as [PlanPartyRef, PlanPartyRef]] : []));
  return {
    ...(rules?.shareUpTo !== undefined ? { shareUpTo: rules.shareUpTo } : {}),
    ...(sets.length ? { shareSets: sets } : {}),
    ...(pairs.length ? { keepApart: pairs } : {}),
    firstFrom: rules?.firstFrom ?? FIRST_FROM,
    ...(rules?.otherTimes ? { otherTimes: rules.otherTimes } : {}),
  };
}

/** What the engine is asked. No name, contact or note is sent: the check needs none of them. */
export function checkRequest(plan: Plan, rows: PlanRow[], date: string, mode: PlanCheck["mode"], seatFirst: SeatFirst): PlanCheck {
  return {
    date,
    mode,
    seatFirst,
    rules: rulesRequest(plan.rules, rows),
    cancel: replacedBy(plan),
    parties: rows.flatMap((row): PlanCheck["parties"] => {
      // It takes no table of this day any more, and the person is asked to drop it.
      if (row.elsewhere === "gone") return [];
      const pinned = row.pinned ? { pinned: true } : {};
      if (!row.stored) {
        return [
          {
            clientId: row.ref,
            time: row.time,
            partySize: row.partySize,
            durationMinutes: row.stay,
            tables: row.tables,
            ...pinned,
          },
        ];
      }
      const edit = plan.edits[row.ref];
      if (!edit) return [];
      const { version, stay: durationMinutes, pinned: _pinned, ...fields } = edit;
      // A party that is only kept at its table holds no edit that could be lost, so it follows the stored version.
      return [
        {
          id: row.ref,
          expectedVersion: hasChanges(edit) ? version : row.stored.version,
          ...fields,
          ...(durationMinutes ? { durationMinutes } : {}),
          ...pinned,
        },
      ];
    }),
  };
}

/** A party that only exists in the plan, as the engine is asked to create it. */
function createRequest(row: PlanRow): PlanApply["create"][number] {
  const guest = {
    ...(row.name ? { name: row.name } : {}),
    ...(row.contact ? { contact: row.contact } : {}),
  };
  return {
    clientId: row.ref,
    time: row.time,
    partySize: row.partySize,
    durationMinutes: row.stay,
    tables: row.tables,
    ...(Object.keys(guest).length ? { guest } : {}),
    ...(row.note ? { commentary: row.note } : {}),
    ...(row.members.length ? { joined: joinedOf(row) } : {}),
  };
}

/** Who a joined party is made of, as the reservation keeps it. */
function joinedOf(row: PlanRow): Joined {
  const members = row.members.map((member) => ({
    name: member.name,
    ...(member.contact ? { contact: member.contact } : {}),
    partySize: member.partySize,
    ...(member.note ? { commentary: member.note } : {}),
    ...(member.stay ? { durationMinutes: member.stay } : {}),
  }));
  return { members, ...(row.byHand ? { byHand: true as const } : {}) };
}

/** A reservation the plan replaced, as the engine is asked to book it again: exactly as it was saved. */
function bookedAgain(stored: Reservation): PlanApply["create"][number] {
  return {
    clientId: `again-${stored.id}`,
    time: stored.time,
    partySize: stored.partySize,
    ...(stored.durationMinutes ? { durationMinutes: stored.durationMinutes } : {}),
    tables: stored.tables ?? [],
    ...(stored.guest.name || stored.guest.contact ? { guest: { ...(stored.guest.name ? { name: stored.guest.name } : {}), ...(stored.guest.contact ? { contact: stored.guest.contact } : {}) } } : {}),
    ...(stored.commentary ? { commentary: stored.commentary } : {}),
    ...(stored.joined ? { joined: stored.joined } : {}),
  };
}

/** The edit of a stored party, as the engine is asked to change it. */
function changeRequest(row: PlanRow, edit: PartyEdit): PlanApply["changes"][number] {
  const { version, stay: durationMinutes, pinned: _pinned, ...fields } = edit;
  return {
    id: row.ref,
    expectedVersion: version,
    ...fields,
    ...(durationMinutes ? { durationMinutes } : {}),
  };
}

/** The plan as the engine is asked to make it real. */
export function applyRequest(plan: Plan, rows: PlanRow[], date: string): PlanApply {
  const changes: PlanApply["changes"] = [];
  const create: PlanApply["create"] = [];
  for (const row of changedRows(rows)) {
    const edit = plan.edits[row.ref];
    if (!row.stored) create.push(createRequest(row));
    else if (edit) changes.push(changeRequest(row, edit));
  }
  return { date, changes, create, cancel: replacedBy(plan).map((party) => ({ ...party, replaced: true as const })) };
}

/** What saving a plan answered: the new version of each changed reservation, and the reservation made for each new party. */
export interface SavedAnswer {
  changed: { id: string; version: number }[];
  created: { clientId: string; id: string; version: number }[];
}

/**
 * What a saved plan leaves on the device: the parties kept at their table and the seating rules, about the
 * reservations that are still on the day, so the next suggestion follows them too. Everything else was saved.
 */
export function keptAfterSave(plan: Plan, saved: SavedAnswer): Plan {
  const gone = new Set(replacedBy(plan).map((party) => party.id));
  const created = new Map(saved.created.map((party) => [party.clientId, party]));
  const versions = new Map(saved.changed.map((party) => [party.id, party.version]));
  const added = new Set(plan.added.map((party) => party.clientId));
  // A new party is now its reservation; a replaced reservation, or a new party that was not saved, is no longer there.
  // TODO(draft): refs of members of a new joined party are neither created, gone nor added, so they stay in the kept
  // rules as dead refs after the save. The day keeps a pair of nobody (shown as "No name", counted in the rules
  // line) and the plan never counts as empty, so it lingers a week. Drop refs of parties that were saved as part of
  // a joined party.
  const idOf = (ref: string): string[] => {
    const made = created.get(ref);
    if (made) return [made.id];
    return gone.has(ref) || added.has(ref) ? [] : [ref];
  };
  const edits: Plan["edits"] = {};
  for (const [id, edit] of Object.entries(plan.edits)) {
    if (edit.pinned && !gone.has(id)) edits[id] = { version: versions.get(id) ?? edit.version, pinned: true };
  }
  for (const party of plan.added) {
    const made = created.get(party.clientId);
    if (party.pinned && made) edits[made.id] = { version: made.version, pinned: true };
  }
  const rules = plan.rules;
  return setRules({ edits, added: [] }, () => ({
    ...rules,
    shareSets: (rules?.shareSets ?? []).map((set) => set.flatMap(idOf)).filter((set) => set.length >= 2),
    keepApart: (rules?.keepApart ?? []).flatMap(([a, b]) => {
      const [one] = idOf(a);
      const [other] = idOf(b);
      return one && other ? [[one, other] as [string, string]] : [];
    }),
  }));
}

/** The stored values of the fields the plan changed about a booked party. */
function storedFields(row: PlanRow, stored: Reservation): PlanFields {
  const was = (field: PlanRow["changed"][number]) => row.changed.includes(field);
  return {
    ...(was("tables") ? { tables: stored.tables ?? [] } : {}),
    ...(was("partySize") ? { partySize: stored.partySize } : {}),
    ...(was("time") ? { time: stored.time } : {}),
    ...(was("stay") && stored.durationMinutes ? { durationMinutes: stored.durationMinutes } : {}),
  };
}

/**
 * The plan that takes `applied` back: everybody where they were, the parties it created cancelled, and each of the
 * `replaced` reservations, which it cancelled, booked again.
 */
export function inverseRequest(
  rows: PlanRow[],
  date: string,
  applied: {
    changed: { id: string; version: number }[];
    created: { id: string; version: number }[];
  },
  replaced: Reservation[] = [],
): PlanApply {
  const versions = new Map(applied.changed.map(({ id, version }) => [id, version]));
  return {
    date,
    changes: rows.flatMap((row) => {
      const version = versions.get(row.ref);
      if (!row.stored || version === undefined) return [];
      return [{ id: row.stored.id, expectedVersion: version, ...storedFields(row, row.stored) }];
    }),
    create: replaced.map(bookedAgain),
    cancel: applied.created.map(({ id, version }) => ({
      id,
      expectedVersion: version,
    })),
  };
}

/** Who hears about this plan: a guest whose time or party size changes, and a new guest, when there is an address. */
export const mailedRows = (rows: PlanRow[], sendsEmail: boolean) =>
  sendsEmail
    ? rows.filter((row) => row.contact.includes("@") && (!row.stored || row.changed.includes("time") || row.changed.includes("partySize")))
    : [];

/** Who holds each table while `row` is there: other parties of the plan, and parties of the days around it. */
export function heldDuring(row: PlanRow, rows: PlanRow[], nearby: Reservation[], date: string, turnTimes: TurnTimes) {
  const start = minutesOf(row.time);
  const end = start + row.stay;
  const held = new Map<string, number>();
  const hold = (ids: string[], from: number, until: number) => {
    if (from >= end || until <= start) return;
    for (const id of ids) held.set(id, Math.max(held.get(id) ?? 0, until));
  };
  for (const other of rows) {
    if (other.ref !== row.ref && other.elsewhere !== "gone") hold(other.tables, minutesOf(other.time), minutesOf(other.time) + other.stay);
  }
  for (const other of nearby) {
    if (other.date === date || !isActive(other)) continue;
    const from = Math.round((Date.parse(`${other.date}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 60_000) + minutesOf(other.time);
    hold(other.tables ?? [], from, from + storedStay(other, turnTimes));
  }
  return held;
}

/** 25 hours after midnight is 01:00. */
export const clockOf = (minutes: number) => {
  const inDay = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(inDay / 60)).padStart(2, "0")}:${String(inDay % 60).padStart(2, "0")}`;
};

/** Two parties may share a table, or must never sit at one: each pair once, and never both at the same time. */
export type PairKind = "share" | "apart";

const samePair = (pair: readonly string[], a: string, b: string) => pair.length === 2 && pair.includes(a) && pair.includes(b);

/** The parties `ref` is paired with, of one kind. */
export function pairedWith(rules: SeatingRules | undefined, ref: string, kind: PairKind): string[] {
  const pairs: readonly (readonly string[])[] = (kind === "share" ? rules?.shareSets : rules?.keepApart) ?? [];
  return pairs.filter((pair) => pair.includes(ref)).flatMap((pair) => pair.filter((other) => other !== ref));
}

/** Pair two parties. Saying they may share takes back keeping them apart, and the other way round. */
export const pairParties = (plan: Plan, a: string, b: string, kind: PairKind): Plan =>
  setRules(plan, (rules) => {
    const shareSets = (rules.shareSets ?? []).filter((pair) => !samePair(pair, a, b));
    const keepApart = (rules.keepApart ?? []).filter((pair) => !samePair(pair, a, b));
    if (kind === "share") shareSets.push([a, b]);
    else keepApart.push([a, b]);
    return { ...rules, shareSets, keepApart };
  });

/** A set of parties that may share, without `a` and `b` together: `a` keeps every other one of the set. */
const withoutPair = (set: string[], a: string, b: string): string[][] => {
  if (!set.includes(a) || !set.includes(b)) return [set];
  const rest = set.filter((ref) => ref !== a);
  return [...(rest.length >= 2 ? [rest] : []), ...rest.filter((ref) => ref !== b).map((ref) => [a, ref])];
};

/** Take a pairing back. */
export const unpairParties = (plan: Plan, a: string, b: string): Plan =>
  setRules(plan, (rules) => ({
    ...rules,
    shareSets: (rules.shareSets ?? []).flatMap((set) => withoutPair(set, a, b)),
    keepApart: (rules.keepApart ?? []).filter((pair) => !samePair(pair, a, b)),
  }));
