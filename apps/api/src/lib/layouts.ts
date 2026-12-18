import { and, asc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { floorLayoutBooks, floorLayoutChoices, reservations, services, tableAllocations, tables, user, venues } from "../db/schema";
import type { Db } from "./catalog";
import {
  dayBounds,
  dayOf,
  hoursOn,
  LayoutRoom,
  tidyChanges,
  type Layout,
  type LayoutBook,
  type LayoutChanges,
  type LayoutOn,
  type LayoutSchedule,
  type RoomTable,
  type Unavailable,
} from "./layout-room";
import { lockPlanner } from "./table-locks";
import { formatTime, isCalendarDate, localDateTime, toTimestamp } from "./time";

type DbTx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Exec = Pick<Db, "select">;
type ChoiceRow = typeof floorLayoutChoices.$inferSelect;
type TableRow = typeof tables.$inferSelect;

const id = z.string().min(1).max(100);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const date = z.string().refine(isCalendarDate);
const seats = z.number().int().min(1).max(2147483647);
const place = z.number().int().min(-2147483648).max(2147483647);
const distinct = (values: string[]) => new Set(values).size === values.length;

const changesSchema = z
  .strictObject({
    closed: z.array(id).refine(distinct),
    extra: z.array(id).refine(distinct),
    joins: z.array(z.strictObject({ tables: z.array(id).min(2).refine(distinct), seats })),
    moved: z.array(z.strictObject({ id, x: place, y: place, rotation: place })).refine((list) => distinct(list.map((moved) => moved.id))),
  })
  .refine(({ joins }) => distinct(joins.flatMap((join) => join.tables)))
  .refine(({ closed, extra, joins }) => ![...joins.flatMap((join) => join.tables), ...extra].some((table) => closed.includes(table)));

const extraTable = z.strictObject({
  id,
  name: z.string().trim().min(1).max(100),
  seats,
  zone: z.string().max(100).default(""),
  shape: z.string().min(1).max(50).default("round"),
  posX: place.default(0),
  posY: place.default(0),
  rotation: place.default(0),
});
const extraTables = z.array(extraTable).refine((list) => distinct(list.map((table) => table.id)));

const schedule = z
  .strictObject({
    id,
    layoutId: id,
    from: date.nullable(),
    until: date.nullable(),
    days: z.array(z.number().int().min(1).max(7)).min(1).refine((days) => new Set(days).size === days.length),
    start: time.nullable(),
    end: time.nullable(),
  })
  .refine(({ from, until }) => from === null || until === null || from <= until)
  .refine(({ start, end }) => (start === null) === (end === null) && (start === null || start !== end));

const expectedVersion = z.number().int().min(0);
const dryRun = z.boolean().default(false);

export const layoutsSchema = z
  .strictObject({
    expectedVersion,
    dryRun,
    layouts: z
      .array(z.strictObject({ id, name: z.string().trim().min(1).max(100), changes: changesSchema }))
      .refine((list) => distinct(list.map((layout) => layout.id)) && distinct(list.map((layout) => layout.name.toLowerCase()))),
    schedules: z.array(schedule).refine((list) => distinct(list.map((entry) => entry.id))),
    extraTables,
  })
  .refine(({ layouts, schedules }) => schedules.every((entry) => layouts.some((layout) => layout.id === entry.layoutId)));

export const layoutChoiceSchema = z.strictObject({
  expectedVersion,
  dryRun,
  /** Null is the normal floor plan. With `changes`, the layout they started from. */
  layoutId: id.nullable(),
  changes: changesSchema.optional(),
  /** Extra tables the changes put out that the venue does not have yet. */
  extraTables: extraTables.default([]),
  when: z.union([
    z.strictObject({ now: z.literal(true), until: z.union([z.literal("today"), time, z.null()]) }),
    z
      .strictObject({ date, start: time.optional(), end: time.optional() })
      .refine(({ start, end }) => (start === undefined) === (end === undefined) && (start === undefined || start !== end)),
  ]),
});

/** Ending a choice and undoing the last change say nothing but the version they are about. */
export const layoutStepSchema = z.strictObject({ expectedVersion, dryRun });

export type LayoutsInput = z.infer<typeof layoutsSchema>;
export type LayoutStepInput = z.infer<typeof layoutStepSchema>;
export type LayoutChoiceInput = z.infer<typeof layoutChoiceSchema>;

type StoredChoice = Omit<ChoiceRow, "venueId" | "startsAt" | "endsAt" | "madeAt"> & { startsAt: string; endsAt: string | null; madeAt: string };

/** What the last change replaced, which is all that undoing it takes. */
export interface LayoutUndo {
  layouts: Layout[];
  schedules: LayoutSchedule[];
  extraTables: Omit<TableRow, "venueId">[];
  choices: StoredChoice[];
}

const roomTable = ({ id, name, seats, zone, layoutOnly, posX, posY, shape, rotation }: TableRow): RoomTable => ({
  id, name, seats, zone, layoutOnly, place: { x: posX, y: posY, shape, seats, rotation },
});

/** Everything that decides which tables there are from `from` on. A write that reserves tables reads it after `lockPlanner`. */
export async function loadLayoutBook(exec: Exec, venueId: string, timezone: string, from: Date): Promise<LayoutBook> {
  const tableRows = await exec.select().from(tables).where(eq(tables.venueId, venueId));
  const [stored] = await exec.select().from(floorLayoutBooks).where(eq(floorLayoutBooks.venueId, venueId));
  if (!stored) return { tables: tableRows.map(roomTable), layouts: [], schedules: [], choices: [], services: [], timezone };
  const choices = await exec
    .select()
    .from(floorLayoutChoices)
    .where(and(eq(floorLayoutChoices.venueId, venueId), or(isNull(floorLayoutChoices.endsAt), gt(floorLayoutChoices.endsAt, from))));
  const serviceRows = await exec.select().from(services).where(eq(services.venueId, venueId));
  return {
    tables: tableRows.map(roomTable),
    layouts: stored.layouts,
    schedules: stored.schedules,
    choices: choices.map(({ chosenBy, ...choice }) => ({ ...choice, by: chosenBy })),
    services: serviceRows,
    timezone,
  };
}

export async function loadLayoutRoom(exec: Exec, venueId: string, timezone: string, from: Date): Promise<LayoutRoom> {
  return new LayoutRoom(await loadLayoutBook(exec, venueId, timezone, from));
}

/** The reasons as an error carries them: the caller knows tables by name, not by id. */
export function unavailableDetails(room: LayoutRoom, unavailable: Unavailable[]) {
  const names = new Map(room.book.tables.map((table) => [table.id, table.name]));
  return {
    tables: unavailable.map(({ id, reason, with: others, until }) => ({
      id,
      name: names.get(id) ?? "",
      reason,
      ...(others ? { with: others.map((other) => names.get(other) ?? "") } : {}),
      until: until?.toISOString() ?? null,
    })),
  };
}

export interface LayoutParty {
  id: string;
  time: string;
  guestName: string;
  partySize: number;
  tables: string[];
}

export interface LayoutsView {
  version: number;
  layouts: Layout[];
  schedules: LayoutSchedule[];
  extraTables: Omit<TableRow, "venueId" | "layoutOnly">[];
  /** On now or still to come, the first to begin first. */
  choices: {
    id: string;
    layoutId: string | null;
    changes: LayoutChanges | null;
    startsAt: string;
    endsAt: string | null;
    by: string;
    /** The day of the restaurant it begins in, and whether it lasts for exactly that day. */
    date: string;
    allDay: boolean;
  }[];
  /** The layout on at the moment asked about. */
  on: {
    layoutId: string | null;
    changes: LayoutChanges;
    /** Changes made just for now, not the layout as it is kept. */
    changed: boolean;
    reason: LayoutOn["reason"];
    choiceId: string | null;
    scheduleId: string | null;
    until: string | null;
    /** The last day of the restaurant it is on. Null with `until`. */
    lastDate: string | null;
    by: string | null;
    /** What would be on without the choice. Null when the layout on is not a choice. */
    otherwise: { layoutId: string | null; changed: boolean } | null;
  };
  /** Booked parties to come whose tables the layout on at their time does not offer. */
  needTable: { date: string; parties: LayoutParty[] }[];
  /** Whose change can be undone. Null when there is none. */
  undo: { by: string } | null;
}

/** People go by their name in the app. Someone who has none, or has left, goes by the address they signed in with. */
async function namesOf(exec: Exec, emails: string[]): Promise<(email: string) => string> {
  const wanted = [...new Set(emails.filter(Boolean))];
  const rows = wanted.length ? await exec.select({ email: user.email, name: user.name }).from(user).where(inArray(user.email, wanted)) : [];
  const names = new Map(rows.map((row) => [row.email, row.name]));
  return (email) => names.get(email) || email;
}

// TODO(layouts): layoutsView loads choices only if they end after `now`, but `moment` may be earlier. Asked about a past
// time, a choice that has since ended is missing and the answer says the normal plan was on. Load from the earlier of the two.
/** `moment` is the venue-local date and time to tell the layout of. Left out, it is now. */
export async function layoutsView(
  exec: Exec,
  venueId: string,
  now: Date,
  moment?: { date: string; time: string },
): Promise<LayoutsView | null> {
  const [venue] = await exec.select({ timezone: venues.timezone }).from(venues).where(eq(venues.id, venueId));
  if (!venue) return null;
  const room = await loadLayoutRoom(exec, venueId, venue.timezone, now);
  const { book } = room;
  const [stored] = await exec.select().from(floorLayoutBooks).where(eq(floorLayoutBooks.venueId, venueId));
  const extras = await exec
    .select()
    .from(tables)
    .where(and(eq(tables.venueId, venueId), eq(tables.layoutOnly, true)))
    .orderBy(tables.name, tables.id);
  const nameOf = await namesOf(exec, [...book.choices.map((choice) => choice.by), stored?.changedBy ?? ""]);
  const at = moment ? toTimestamp(moment.date, moment.time, venue.timezone) : now;
  const on = room.at(at);
  const chosen = book.choices.find((choice) => choice.id === on.choiceId);
  const otherwise = chosen && room.without(chosen.id, at);
  const dayAt = (instant: Date) => dayOf(book.services, instant, venue.timezone);
  const lastsDay = (date: string, startsAt: Date, endsAt: Date | null) => {
    const { start, end } = dayBounds(book.services, date, venue.timezone);
    return startsAt.getTime() === start.getTime() && endsAt?.getTime() === end.getTime();
  };
  return {
    version: stored?.version ?? 0,
    layouts: book.layouts.map((layout) => ({ ...layout, changes: tidyChanges(layout.changes, book.tables) })),
    schedules: book.schedules,
    extraTables: extras.map(({ venueId: _venue, layoutOnly: _extra, ...table }) => table),
    choices: [...book.choices]
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.madeAt.getTime() - b.madeAt.getTime())
      .map(({ id, layoutId, changes, startsAt, endsAt, by }) => ({
        id,
        layoutId,
        changes: changes && tidyChanges(changes, book.tables),
        startsAt: startsAt.toISOString(),
        endsAt: endsAt?.toISOString() ?? null,
        by: nameOf(by),
        date: dayAt(startsAt),
        allDay: lastsDay(dayAt(startsAt), startsAt, endsAt),
      })),
    on: {
      layoutId: on.layoutId,
      changes: tidyChanges(on.changes, book.tables),
      changed: !!chosen?.changes,
      reason: on.reason,
      choiceId: on.choiceId ?? null,
      scheduleId: on.scheduleId ?? null,
      until: on.endsAt?.toISOString() ?? null,
      lastDate: on.endsAt && dayAt(new Date(on.endsAt.getTime() - 1)),
      by: chosen ? nameOf(chosen.by) : null,
      otherwise: otherwise
        ? { layoutId: otherwise.layoutId, changed: book.choices.some((choice) => choice.id === otherwise.choiceId && choice.changes !== null) }
        : null,
    },
    needTable: await partiesWithoutTable(exec, venueId, room, now),
    undo: stored?.undo ? { by: nameOf(stored.changedBy) } : null,
  };
}

/** A party that already sits stays where it is, so only `booked` ones are counted. */
async function partiesWithoutTable(exec: Exec, venueId: string, room: LayoutRoom, now: Date): Promise<LayoutsView["needTable"]> {
  const { tables: known, schedules, choices, timezone } = room.book;
  // The normal plan has every table it ever had. Only an extra one may have left with the layout that put it out.
  if (schedules.length === 0 && choices.length === 0 && !known.some((table) => table.layoutOnly)) return [];
  const held = await exec
    .select({ row: reservations, tableId: tableAllocations.tableId })
    .from(tableAllocations)
    .innerJoin(reservations, eq(reservations.id, tableAllocations.reservationId))
    .where(
      and(
        eq(tableAllocations.venueId, venueId),
        eq(tableAllocations.active, true),
        eq(reservations.status, "booked"),
        gt(reservations.endsAt, now),
      ),
    )
    .orderBy(asc(reservations.startsAt), asc(reservations.id), asc(tableAllocations.tableId));
  const parties = new Map<string, { row: typeof reservations.$inferSelect; tables: string[] }>();
  for (const { row, tableId } of held) {
    const party = parties.get(row.id) ?? { row, tables: [] };
    party.tables.push(tableId);
    parties.set(row.id, party);
  }
  const byDate = new Map<string, LayoutParty[]>();
  for (const { row, tables: own } of parties.values()) {
    if (!lacksTable(room, own, row)) continue;
    const list = byDate.get(row.date) ?? [];
    list.push({ id: row.id, time: formatTime(row.startsAt, timezone), guestName: row.guestName, partySize: row.partySize, tables: own });
    byDate.set(row.date, list);
  }
  return [...byDate].map(([date, list]) => ({ date, parties: list })).sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** The seats of tables a party already has. A layout that no longer offers them does not take their seats away. */
export function heldSeats(room: LayoutRoom, tableIds: string[], startsAt: Date, endsAt: Date): number {
  return (
    room.seatsDuring(tableIds, startsAt, endsAt) ??
    room.book.tables.filter((table) => tableIds.includes(table.id)).reduce((sum, table) => sum + table.seats, 0)
  );
}

/** Whether the layout leaves a party without its tables: one is not offered, or their join has too few seats for it. */
export function lacksTable(room: LayoutRoom, own: string[], party: { startsAt: Date; endsAt: Date; partySize: number }): boolean {
  const known = own.filter((id) => room.book.tables.some((table) => table.id === id));
  if (known.length === 0) return false;
  const seated = room.seatsDuring(known, party.startsAt, party.endsAt);
  if (seated === null) return true;
  const apart = known.reduce((sum, id) => sum + (room.book.tables.find((table) => table.id === id)?.seats ?? 0), 0);
  return seated < party.partySize && apart >= party.partySize;
}

export type LayoutsFailure =
  | { ok: false; code: "venue_not_found" | "invalid_request" }
  | { ok: false; code: "layouts_changed"; by: string };
export type LayoutsResult = { ok: true; view: LayoutsView } | LayoutsFailure;

class Refused extends Error {
  constructor(readonly failure: LayoutsFailure) {
    super(failure.code);
  }
}
/** Ends a dry run: the transaction rolls back and the view it would have left is the answer. */
class DryRun extends Error {
  constructor(readonly view: LayoutsView) {
    super("dry run");
  }
}
const invalid = () => new Refused({ ok: false, code: "invalid_request" });

interface Change {
  tx: DbTx;
  /** The minute of the change. */
  now: Date;
  /** The moment of the change, which tells two made in one minute apart. */
  madeAt: Date;
  timezone: string;
  services: (typeof services.$inferSelect)[];
  stored: typeof floorLayoutBooks.$inferSelect;
  tables: TableRow[];
  /** Choices that have not ended. */
  choices: ChoiceRow[];
}

/**
 * Every change of the layouts: one transaction that holds the planner's lock, so no party is given a table while the
 * room changes (ADR-0032), and the version the caller read. What it replaced is kept, so it can be undone.
 */
async function change(
  db: Db,
  venueId: string,
  by: string,
  request: { expectedVersion: number; dryRun?: boolean; undoes?: boolean; now?: Date },
  run: (change: Change) => Promise<void>,
): Promise<LayoutsResult> {
  const madeAt = request.now ?? new Date();
  // The floor is asked about by the minute, so a change counts from the start of the minute it is made in.
  const now = new Date(Math.floor(madeAt.getTime() / 60_000) * 60_000);
  try {
    const view = await db.transaction(async (tx) => {
      await lockPlanner(tx, venueId);
      const [venue] = await tx.select({ timezone: venues.timezone }).from(venues).where(eq(venues.id, venueId));
      if (!venue) throw new Refused({ ok: false, code: "venue_not_found" });
      await tx.insert(floorLayoutBooks).values({ venueId }).onConflictDoNothing();
      const [stored] = await tx.select().from(floorLayoutBooks).where(eq(floorLayoutBooks.venueId, venueId)).for("update");
      if (stored.version !== request.expectedVersion) {
        throw new Refused({ ok: false, code: "layouts_changed", by: (await namesOf(tx, [stored.changedBy]))(stored.changedBy) });
      }
      const tableRows = await tx.select().from(tables).where(eq(tables.venueId, venueId));
      const choices = await tx
        .select()
        .from(floorLayoutChoices)
        .where(and(eq(floorLayoutChoices.venueId, venueId), or(isNull(floorLayoutChoices.endsAt), gt(floorLayoutChoices.endsAt, now))));
      const serviceRows = await tx.select().from(services).where(eq(services.venueId, venueId));
      await run({ tx, now, madeAt, timezone: venue.timezone, services: serviceRows, stored, tables: tableRows, choices });
      const undo: LayoutUndo = {
        layouts: stored.layouts,
        schedules: stored.schedules,
        extraTables: tableRows.filter((table) => table.layoutOnly).map(({ venueId: _venue, ...table }) => table),
        choices: choices.map(({ venueId: _venue, startsAt, endsAt, madeAt, ...choice }) => ({
          ...choice,
          startsAt: startsAt.toISOString(),
          endsAt: endsAt?.toISOString() ?? null,
          madeAt: madeAt.toISOString(),
        })),
      };
      await tx
        .update(floorLayoutBooks)
        .set({ version: stored.version + 1, changedBy: by, undo: request.undoes ? null : undo })
        .where(eq(floorLayoutBooks.venueId, venueId));
      const left = await layoutsView(tx, venueId, now);
      if (left === null) throw new Refused({ ok: false, code: "venue_not_found" });
      // A dry run says what would be there, under the version the caller still has.
      if (request.dryRun) throw new DryRun({ ...left, version: stored.version });
      return left;
    });
    return { ok: true, view };
  } catch (error) {
    if (error instanceof DryRun) return { ok: true, view: error.view };
    if (error instanceof Refused) return error.failure;
    throw error;
  }
}

/** The extra tables of the venue become `wanted`. One that a party still holds stays until nobody does. */
async function setExtraTables({ tx, now, tables: rows }: Change, venueId: string, wanted: Omit<TableRow, "venueId" | "layoutOnly">[]) {
  const extras = rows.filter((table) => table.layoutOnly);
  const normal = new Set(rows.filter((table) => !table.layoutOnly).map((table) => table.id));
  if (wanted.some((table) => normal.has(table.id))) throw invalid();
  const gone = extras.filter((table) => !wanted.some((other) => other.id === table.id)).map((table) => table.id);
  if (gone.length) {
    const holds = await tx
      .select({ id: tableAllocations.tableId })
      .from(tableAllocations)
      .where(
        and(
          eq(tableAllocations.venueId, venueId),
          inArray(tableAllocations.tableId, gone),
          eq(tableAllocations.active, true),
          gt(tableAllocations.endsAt, now),
        ),
      );
    const free = gone.filter((id) => !holds.some((hold) => hold.id === id));
    if (free.length) await tx.delete(tables).where(and(eq(tables.venueId, venueId), inArray(tables.id, free)));
  }
  for (const table of wanted) {
    const row = { ...table, layoutOnly: true };
    await tx.insert(tables).values({ ...row, venueId }).onConflictDoUpdate({ target: [tables.venueId, tables.id], set: row });
  }
}

/** Changes may name only tables there are, and put out only extra ones. */
function assertKnown(changes: LayoutChanges, rows: { id: string; layoutOnly: boolean }[]) {
  const byId = new Map(rows.map((table) => [table.id, table]));
  const open = (table: string) => byId.get(table)?.layoutOnly === false || changes.extra.includes(table);
  const known =
    changes.extra.every((table) => byId.get(table)?.layoutOnly) &&
    changes.closed.every((table) => byId.get(table)?.layoutOnly === false) &&
    changes.joins.every((join) => join.tables.every(open)) &&
    changes.moved.every((moved) => byId.has(moved.id));
  if (!known) throw invalid();
}

/** One date has one day of the week, so the days say nothing about it and cannot keep it from coming on. */
const tidySchedule = (entry: LayoutSchedule): LayoutSchedule => ({
  ...entry,
  days: entry.from !== null && entry.from === entry.until ? [1, 2, 3, 4, 5, 6, 7] : [...entry.days].sort(),
});

/** Replaces the layouts, their schedules in order, and the extra tables. */
export function saveLayouts(db: Db, venueId: string, input: LayoutsInput, by: string, now?: Date): Promise<LayoutsResult> {
  return change(db, venueId, by, { ...input, now }, async (current) => {
    const { tx, tables: rows } = current;
    const room = [...rows.filter((table) => !table.layoutOnly), ...input.extraTables.map((table) => ({ ...table, layoutOnly: true }))];
    // A table removed from the normal plan since the caller read it is dropped, as it is from every layout (C87).
    const layouts = input.layouts.map((layout) => ({ ...layout, changes: tidyChanges(layout.changes, room) }));
    for (const layout of layouts) assertKnown(layout.changes, room);
    await setExtraTables(current, venueId, input.extraTables);
    const kept = new Set(input.layouts.map((layout) => layout.id));
    await tx
      .update(floorLayoutBooks)
      .set({ layouts, schedules: input.schedules.map(tidySchedule) })
      .where(eq(floorLayoutBooks.venueId, venueId));
    // A layout that is gone can no longer be on. Changes made just for now stand on their own.
    for (const choice of current.choices) {
      if (choice.layoutId === null || kept.has(choice.layoutId)) continue;
      const row = and(eq(floorLayoutChoices.venueId, venueId), eq(floorLayoutChoices.id, choice.id));
      if (choice.changes) await tx.update(floorLayoutChoices).set({ layoutId: null }).where(row);
      else await tx.delete(floorLayoutChoices).where(row);
    }
  });
}

async function endChoice({ tx, now }: Change, choice: ChoiceRow) {
  const row = and(eq(floorLayoutChoices.venueId, choice.venueId), eq(floorLayoutChoices.id, choice.id));
  if (choice.startsAt < now) await tx.update(floorLayoutChoices).set({ endsAt: now }).where(row);
  else await tx.delete(floorLayoutChoices).where(row);
}

type ChoiceWhen = LayoutChoiceInput["when"];
type ChoiceSpan = { startsAt: Date; endsAt: Date | null };

/** Adds the extra tables a choice brings to those the venue already has out. */
async function addExtraTables(current: Change, venueId: string, extra: LayoutChoiceInput["extraTables"]) {
  const own = current.tables.filter((table) => table.layoutOnly).map(({ venueId: _venue, layoutOnly: _extra, ...table }) => table);
  await setExtraTables(current, venueId, [...own.filter((table) => !extra.some((other) => other.id === table.id)), ...extra]);
}

/** A choice from now: until the end of today, a time, or for good. */
async function spanFromNow(current: Change, until: Extract<ChoiceWhen, { now: true }>["until"]): Promise<ChoiceSpan> {
  const { timezone, services: hours } = current;
  let endsAt: Date | null = null;
  if (until === "today") endsAt = dayBounds(hours, dayOf(hours, current.now, timezone), timezone).end;
  else if (until !== null) {
    const local = localDateTime(current.now, timezone);
    endsAt = hoursOn(local.date, local.time, until, timezone).end;
  }
  // A switch takes effect now, so it ends what is on now and would win over it.
  for (const choice of current.choices) {
    if (choice.startsAt <= current.now && (choice.endsAt !== null || endsAt === null)) await endChoice(current, choice);
  }
  return { startsAt: current.now, endsAt };
}

/** A choice for a date: its own hours, or the whole service day. */
async function spanOnDate(current: Change, when: Exclude<ChoiceWhen, { now: true }>): Promise<ChoiceSpan> {
  const { timezone, services: hours } = current;
  const span = when.start !== undefined && when.end !== undefined ? hoursOn(when.date, when.start, when.end, timezone) : dayBounds(hours, when.date, timezone);
  if (span.end <= current.now) throw invalid();
  // The one made last wins, so an earlier choice that lies within this one could never be on again.
  for (const choice of current.choices) {
    if (choice.endsAt !== null && choice.startsAt >= span.start && choice.endsAt <= span.end) await endChoice(current, choice);
  }
  return { startsAt: span.start, endsAt: span.end };
}

/** Puts a layout, the normal plan, or changes just for that time, on for a stretch of time. */
export function chooseLayout(db: Db, venueId: string, input: LayoutChoiceInput, by: string, now?: Date): Promise<LayoutsResult> {
  return change(db, venueId, by, { ...input, now }, async (current) => {
    const { tx, stored, tables: rows } = current;
    const { when, layoutId } = input;
    if (layoutId !== null && !stored.layouts.some((layout) => layout.id === layoutId)) throw invalid();
    if (input.extraTables.length) await addExtraTables(current, venueId, input.extraTables);
    if (input.changes) assertKnown(input.changes, [...rows, ...input.extraTables.map((table) => ({ id: table.id, layoutOnly: true }))]);

    const { startsAt, endsAt } = "now" in when ? await spanFromNow(current, when.until) : await spanOnDate(current, when);
    // Hours that a clock change leaves nothing of.
    if (endsAt !== null && endsAt <= startsAt) throw invalid();
    await tx.insert(floorLayoutChoices).values({
      venueId, id: crypto.randomUUID(), layoutId, changes: input.changes ?? null, startsAt, endsAt, chosenBy: by, madeAt: current.madeAt,
    });
  });
}

/** Ends a choice that is on, or drops one that has not begun. Whatever comes next in line is on again. */
export function dropChoice(db: Db, venueId: string, choiceId: string, input: LayoutStepInput, by: string, now?: Date): Promise<LayoutsResult> {
  return change(db, venueId, by, { ...input, now }, async (current) => {
    const choice = current.choices.find((row) => row.id === choiceId);
    if (!choice) throw invalid();
    await endChoice(current, choice);
  });
}

/** Puts back what the last change replaced. It can be done once, and only while nothing else has changed. */
export function undoLayouts(db: Db, venueId: string, input: LayoutStepInput, by: string, now?: Date): Promise<LayoutsResult> {
  return change(db, venueId, by, { ...input, undoes: true, now }, async (current) => {
    const { tx, stored, choices } = current;
    const before = stored.undo;
    if (!before) throw invalid();
    await setExtraTables(current, venueId, before.extraTables.map(({ layoutOnly: _extra, ...table }) => table));
    await tx.update(floorLayoutBooks).set({ layouts: before.layouts, schedules: before.schedules }).where(eq(floorLayoutBooks.venueId, venueId));
    // Those the change ended are among `before`; those it made are not.
    const touched = [...new Set([...choices.map((choice) => choice.id), ...before.choices.map((choice) => choice.id)])];
    if (touched.length) {
      await tx.delete(floorLayoutChoices).where(and(eq(floorLayoutChoices.venueId, venueId), inArray(floorLayoutChoices.id, touched)));
    }
    if (before.choices.length) {
      await tx.insert(floorLayoutChoices).values(
        before.choices.map((choice) => ({
          ...choice,
          venueId,
          startsAt: new Date(choice.startsAt),
          endsAt: choice.endsAt === null ? null : new Date(choice.endsAt),
          madeAt: new Date(choice.madeAt),
        })),
      );
    }
  });
}
