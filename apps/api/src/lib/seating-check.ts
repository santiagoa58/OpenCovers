import { and, eq, gt, inArray, lt } from "drizzle-orm";
import { z } from "zod";
import { reservations, services, tableAllocations, venues } from "../db/schema";
import type { Unit } from "./layout-room";
import { loadLayoutRoom } from "./layouts";
import { ACTIVE_STATUSES } from "./reservation-statuses";
import type { Db, ReservationRow, VenueRow } from "./reservation-types";
import { type CheckedDay, DayCheck } from "./seating-check-problems";
import type { Entry, SeatingAnswer } from "./seating-check-types";
import { DayRoom } from "./seating-fixes";
import { PLAN_PARTIES, planClientId, planDate, planPartySize, planStay, planTables, planTime } from "./seating-plan";
import { SEAT_FIRST, type SeatFirst, suggestTables, type Taken } from "./seating-suggest";
import { addDays, formatTime, toTimestamp } from "./time";
import { turnMinutes } from "./turn-times";

const MINUTE = 60_000;

const known = z.strictObject({
  id: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  tables: planTables.optional(),
  partySize: planPartySize.optional(),
  time: planTime.optional(),
  durationMinutes: planStay.optional(),
  pinned: z.boolean().optional(),
});
const added = z.strictObject({
  clientId: planClientId,
  time: planTime,
  partySize: planPartySize,
  durationMinutes: planStay.optional(),
  tables: planTables.optional(),
  pinned: z.boolean().optional(),
  zone: z.string().optional(),
});

export const seatingCheckSchema = z
  .strictObject({
    date: planDate,
    mode: z.enum(["check", "suggest"]).default("check"),
    seatFirst: z.enum(SEAT_FIRST).default("biggest_groups"),
    parties: z.array(z.union([known, added])).max(PLAN_PARTIES),
  })
  .refine(({ parties }) => {
    const refs = parties.map((party) => ("id" in party ? party.id : party.clientId));
    return new Set(refs).size === refs.length;
  });
export type SeatingCheck = z.infer<typeof seatingCheckSchema>;

type SentParty = Extract<SeatingCheck["parties"][number], { id: string }>;
type AddedParty = Exclude<SeatingCheck["parties"][number], { id: string }>;

/** A stored party of the day, with what the plan sends for it. */
function storedEntry(row: ReservationRow, sent: SentParty | undefined, before: string[], date: string, venue: VenueRow): Entry {
  const partySize = sent?.partySize ?? row.partySize;
  const seats = sent?.tables ?? before;
  const sentTime = sent?.time;
  const timeChanged = sentTime !== undefined && sentTime !== formatTime(row.startsAt, venue.timezone);
  const start = timeChanged ? toTimestamp(date, sentTime, venue.timezone).getTime() : row.startsAt.getTime();
  const end = start + (sent?.durationMinutes !== undefined ? sent.durationMinutes * MINUTE : row.endsAt.getTime() - row.startsAt.getTime());
  const moved = [...seats].sort().join("\0") !== [...before].sort().join("\0");
  return {
    ref: row.id,
    key: { id: row.id },
    start,
    end,
    size: partySize,
    zone: row.zone,
    tables: [...seats].sort(),
    seated: row.status === "seated",
    pinned: sent?.pinned === true && seats.length > 0,
    judged: timeChanged,
    relocated: moved,
    touched: timeChanged || moved || partySize !== row.partySize || end - start !== row.endsAt.getTime() - row.startsAt.getTime(),
    stale: sent !== undefined && sent.expectedVersion !== row.version,
  };
}

/** A party the plan adds. */
function addedEntry(party: AddedParty, date: string, venue: VenueRow): Entry {
  const start = toTimestamp(date, party.time, venue.timezone).getTime();
  const minutes = party.durationMinutes ?? turnMinutes(venue.turnTimes, party.partySize);
  const seats = party.tables ?? [];
  return {
    ref: party.clientId,
    key: { clientId: party.clientId },
    start,
    end: start + minutes * MINUTE,
    size: party.partySize,
    zone: party.zone ?? "",
    tables: [...seats].sort(),
    seated: false,
    pinned: party.pinned === true && seats.length > 0,
    judged: true,
    relocated: true,
    touched: true,
    stale: false,
  };
}

/** Every party of the plan in arrival order, and the ids it sends that are no longer on the day. */
function planEntries(plan: SeatingCheck, day: ReservationRow[], held: Map<string, string[]>, venue: VenueRow) {
  const sentById = new Map(plan.parties.flatMap((party) => ("id" in party ? [[party.id, party] as const] : [])));
  const entries = day.map((row) => storedEntry(row, sentById.get(row.id), held.get(row.id) ?? [], plan.date, venue));
  // Cancelled, finished or moved to another day by someone else since the plan read it.
  const present = new Set(day.map((row) => row.id));
  const missing = [...sentById.keys()].filter((id) => !present.has(id));
  for (const party of plan.parties) {
    if (!("id" in party)) entries.push(addedEntry(party, plan.date, venue));
  }
  entries.sort((a, b) => a.start - b.start || (a.ref < b.ref ? -1 : 1));
  return { entries, missing };
}

type Suggested = ReturnType<typeof suggest> | null;

function answerParty(entry: Entry, suggested: Suggested, check: DayCheck, day: CheckedDay) {
  const ceiling = day.venue.overbookingCeiling;
  const seats = suggested?.tables.get(entry.ref) ?? entry.tables;
  const guests = entry.tables.length === 0 ? check.unseatedWith(entry) : 0;
  return {
    ...entry.key,
    time: day.clock(entry.start),
    partySize: entry.size,
    durationMinutes: Math.round((entry.end - entry.start) / MINUTE),
    tables: seats,
    moved: seats.join("\0") !== entry.tables.join("\0"),
    overbooking: entry.tables.length === 0 && guests <= ceiling ? { guests, ceiling } : null,
  };
}

function answerOf(day: CheckedDay, check: DayCheck, suggested: Suggested): SeatingAnswer {
  const { entries, clock } = day;
  const moments = entries.map((entry) => ({ at: entry.start, guests: check.guestsAt(entry.start) }));
  const busiest = moments.reduce<(typeof moments)[number] | null>((most, moment) => (!most || moment.guests > most.guests ? moment : most), null);
  return {
    parties: entries.map((entry) => answerParty(entry, suggested, check, day)),
    problems: check.problems.sort((a, b) => a.at - b.at).map(({ problem }) => problem),
    summary: {
      parties: entries.length,
      guests: entries.reduce((sum, entry) => sum + entry.size, 0),
      busiest: busiest && { time: clock(busiest.at), guests: busiest.guests, seats: check.seatsAt(busiest.at) },
    },
    suggestion: suggested && { complete: suggested.complete, shorterVisits: suggested.shorterVisits },
  };
}

/**
 * Says what stops a plan for one day from being applied, what would settle each problem, and, when asked, where
 * everyone could sit. It writes nothing. It reads the stored day at one moment, so `applySeatingPlan` still has the
 * last word.
 */
export async function checkSeatingPlan(
  db: Db,
  venueId: string,
  plan: SeatingCheck,
  /** Asked by a member in the staff app, whose times are not held to the opening hours (ADR-0033). */
  staff = false,
): Promise<{ ok: true; answer: SeatingAnswer } | { ok: false; code: "venue_not_found" }> {
  const stored = await db.transaction((tx) => readDay(tx, venueId, plan.date), {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
  if (!stored) return { ok: false, code: "venue_not_found" };
  const { venue, serviceRows, layout, rows, held } = stored;
  const clock = (ms: number) => formatTime(new Date(ms), venue.timezone);
  const others = rows.filter((row) => row.date !== plan.date);
  const { entries, missing } = planEntries(plan, rows.filter((row) => row.date === plan.date), held, venue);
  const taken = others.flatMap((row) =>
    (held.get(row.id) ?? []).map((tableId) => ({ tableId, start: row.startsAt.getTime(), end: row.endsAt.getTime() })),
  );
  const room = new DayRoom(layout, entries, taken);
  const day: CheckedDay = { date: plan.date, venue, serviceRows, layout, entries, others, held, room, clock, staff };
  const check = new DayCheck(day);
  for (const id of missing) check.note(0, { kind: "reservation_changed", parties: [{ id }], fixes: [] });
  for (const [i, entry] of entries.entries()) check.checkEntry(i, entry);
  const suggested = plan.mode === "suggest" ? suggest(room, entries, taken, plan.seatFirst) : null;
  return { ok: true, answer: answerOf(day, check, suggested) };
}

/**
 * Tables for everyone, out of what the layouts offer each visit. A party the first answer leaves without one, because
 * the layout closed tables of the area it asked for, may then be given one elsewhere (ADR-0032).
 */
function suggest(room: DayRoom, entries: Entry[], taken: Taken[], seatFirst: SeatFirst) {
  const found = suggestAs(room, entries, taken, seatFirst);
  return { ...found, shorterVisits: shorterVisits(room, entries, taken, seatFirst, found.tables) };
}

/** The search each trial of a shorter visit may take: enough to count who is left, a tenth of the suggestion's own. */
const TRIAL_STEPS = 6_000;
const STEP = 15 * MINUTE;

/** The parties the plan adds that a suggestion leaves without a table. */
const leftOut = (entries: Entry[], tables: Map<string, string[]>) =>
  entries.filter((entry) => "clientId" in entry.key && !entry.seated && !entry.pinned && !tables.get(entry.ref)?.length).length;

/**
 * One visit for every party the plan adds, shorter than theirs, that seats more of them: the longest such, in quarter
 * hours, down to half of the longest visit they have, which is as much as a fix ever asks anyone to give up. Only
 * worked out to be offered: the suggestion itself keeps every visit as it is.
 */
function shorterVisits(room: DayRoom, entries: Entry[], taken: Taken[], seatFirst: SeatFirst, tables: Map<string, string[]>) {
  const before = leftOut(entries, tables);
  if (before === 0) return null;
  const added = entries.filter((entry) => "clientId" in entry.key);
  const longest = Math.max(...added.map((entry) => entry.end - entry.start));
  // From the longest visit shorter than the longest one down to half of it, in quarter hours.
  const visits: number[] = [];
  for (let visit = Math.floor((longest - 1) / STEP) * STEP; visit >= Math.max(STEP, longest / 2); visit -= STEP) visits.push(visit);
  const unseatedWith = (visit: number) => {
    const cut = entries.map((entry) => ("clientId" in entry.key ? { ...entry, end: Math.min(entry.end, entry.start + visit) } : entry));
    return leftOut(cut, suggestAs(room, cut, taken, seatFirst, TRIAL_STEPS).tables);
  };
  // The shortest visit seats the most. When even it seats nobody more, there is nothing to offer; else the longest visit
  // that seats as many, found by halving (a shorter visit never leaves more parties without a table).
  const shortest = visits.at(-1);
  if (shortest === undefined) return null;
  const fewest = unseatedWith(shortest);
  if (fewest >= before) return null;
  let low = 0;
  let high = visits.length - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (unseatedWith(visits[middle] ?? shortest) <= fewest) high = middle;
    else low = middle + 1;
  }
  const minutes = visits[low] ?? shortest;
  return { minutes: minutes / MINUTE, shortened: added.filter((entry) => entry.end - entry.start > minutes).length, unseated: fewest };
}

function suggestAs(room: DayRoom, entries: Entry[], taken: Taken[], seatFirst: SeatFirst, steps?: number) {
  const units = new Map<string, Unit>();
  const parties = entries.map((entry) => ({
    ...entry,
    fixed: entry.seated || entry.pinned,
    units: room.layout.unitsDuring(new Date(entry.start), new Date(entry.end)).map((unit) => {
      // A join can have other seats under another layout, and is then another choice.
      const id = (units.get(unit.id)?.seats ?? unit.seats) === unit.seats ? unit.id : `${unit.id} ${unit.seats}`;
      units.set(id, { ...unit, id });
      return id;
    }),
  }));
  const first = suggestTables(parties, [...units.values()], taken, seatFirst, steps);
  const left = new Set(parties.filter((party) => !first.tables.get(party.ref)?.length && room.zoneShrinks(party)).map((party) => party.ref));
  if (left.size === 0) return first;
  return suggestTables(parties.map((party) => (left.has(party.ref) ? { ...party, zone: "" } : party)), [...units.values()], taken, seatFirst, steps);
}

/** The stored day, with whatever a neighbouring day leaves on its tables. */
async function readDay(exec: Pick<Db, "select">, venueId: string, date: string) {
  const [venue] = await exec.select().from(venues).where(eq(venues.id, venueId)).limit(1);
  if (!venue) return null;
  const serviceRows = await exec.select().from(services).where(eq(services.venueId, venueId));
  const layout = await loadLayoutRoom(exec, venueId, venue.timezone, toTimestamp(date, "00:00", venue.timezone));
  // A stay of this day can run into the next one, so the next day's parties count as well.
  const rows = await exec
    .select()
    .from(reservations)
    .where(
      and(
        eq(reservations.venueId, venueId),
        inArray(reservations.status, ACTIVE_STATUSES),
        lt(reservations.startsAt, toTimestamp(addDays(date, 2), "00:00", venue.timezone)),
        gt(reservations.endsAt, toTimestamp(date, "00:00", venue.timezone)),
      ),
    );
  const held = new Map<string, string[]>();
  if (rows.length) {
    const allocations = await exec
      .select({ id: tableAllocations.reservationId, tableId: tableAllocations.tableId })
      .from(tableAllocations)
      .where(and(eq(tableAllocations.active, true), inArray(tableAllocations.reservationId, rows.map((row) => row.id))));
    for (const { id, tableId } of allocations) held.set(id, [...(held.get(id) ?? []), tableId]);
  }
  return { venue, serviceRows, layout, rows, held };
}
