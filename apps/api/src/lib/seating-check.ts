import { and, eq, gt, inArray, lt } from "drizzle-orm";
import { z } from "zod";
import { reservations, services, tableAllocations, venues } from "../db/schema";
import { loadLayoutRoom } from "./layouts";
import { ACTIVE_STATUSES } from "./reservation-statuses";
import type { Db, ReservationRow, VenueRow } from "./reservation-types";
import { type CheckedDay, DayCheck } from "./seating-check-problems";
import type { Entry, SeatingAnswer } from "./seating-check-types";
import { DayRoom } from "./seating-fixes";
import { PLAN_PARTIES, planClientId, planDate, planPartySize, planStay, planTables, planTime } from "./seating-plan";
import { type DaySuggestion, suggestDay, suggestionOf } from "./seating-day-suggest";
import { seatingRulesSchema } from "./seating-rules";
import { SEAT_FIRST } from "./seating-suggest";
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
  /** The area the party asks for from now on; `""` for none. */
  zone: z.string().optional(),
});
const added = z.strictObject({
  clientId: planClientId,
  time: planTime,
  partySize: planPartySize,
  durationMinutes: planStay.optional(),
  tables: planTables.optional(),
  pinned: z.boolean().optional(),
  zone: z.string().optional(),
  /** Never joined with another party, whatever the instructions: one somebody is told about (ADR-0035). */
  ownTable: z.boolean().optional(),
});

export const seatingCheckSchema = z
  .strictObject({
    date: planDate,
    mode: z.enum(["check", "suggest"]).default("check"),
    seatFirst: z.enum(SEAT_FIRST).default("biggest_groups"),
    rules: seatingRulesSchema.default({ firstFrom: 3 }),
    parties: z.array(z.union([known, added])).max(PLAN_PARTIES),
    /** Reservations of the day the plan replaces: each is one of the parties a party the plan adds was joined from (ADR-0035). */
    cancel: z.array(z.strictObject({ id: z.string().min(1), expectedVersion: z.number().int().positive() })).max(PLAN_PARTIES).default([]),
  })
  .refine(({ parties, cancel }) => {
    const refs = [...parties.map((party) => ("id" in party ? party.id : party.clientId)), ...cancel.map((party) => party.id)];
    return new Set(refs).size === refs.length;
  });
export type SeatingCheck = z.infer<typeof seatingCheckSchema>;

type SentParty = Extract<SeatingCheck["parties"][number], { id: string }>;
type AddedParty = Exclude<SeatingCheck["parties"][number], { id: string }>;

/**
 * A stored party of the day, with what the plan sends for it. A party that sits holds its tables until it leaves, so
 * while it stays past its time it holds them until `now` as well. A booked party whose time has passed is not joined
 * with others: the joined party would be booked at a time that is gone.
 */
function storedEntry(row: ReservationRow, sent: SentParty | undefined, before: string[], day: { date: string; venue: VenueRow; now: number }): Entry {
  const { date, venue, now } = day;
  const partySize = sent?.partySize ?? row.partySize;
  const seats = sent?.tables ?? before;
  const sentTime = sent?.time;
  const timeChanged = sentTime !== undefined && sentTime !== formatTime(row.startsAt, venue.timezone);
  const start = timeChanged ? toTimestamp(date, sentTime, venue.timezone).getTime() : row.startsAt.getTime();
  const end = start + (sent?.durationMinutes !== undefined ? sent.durationMinutes * MINUTE : row.endsAt.getTime() - row.startsAt.getTime());
  const moved = [...seats].sort().join("\0") !== [...before].sort().join("\0");
  const zone = sent?.zone ?? row.zone;
  const seated = row.status === "seated";
  return {
    ref: row.id,
    key: { id: row.id },
    start,
    end: seated ? Math.max(end, now) : end,
    stay: Math.round((end - start) / MINUTE),
    size: partySize,
    zone,
    tables: [...seats].sort(),
    seated,
    pinned: sent?.pinned === true && seats.length > 0,
    judged: timeChanged,
    relocated: moved,
    touched:
      timeChanged || moved || zone !== row.zone || partySize !== row.partySize || end - start !== row.endsAt.getTime() - row.startsAt.getTime(),
    stale: sent !== undefined && sent.expectedVersion !== row.version,
    // A party already at its table stays a party of its own (ADR-0035).
    joinable: row.status === "booked" && start >= now,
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
    stay: minutes,
    size: party.partySize,
    zone: party.zone ?? "",
    tables: [...seats].sort(),
    seated: false,
    pinned: party.pinned === true && seats.length > 0,
    judged: true,
    relocated: true,
    touched: true,
    stale: false,
    joinable: party.ownTable !== true,
  };
}

/** Every party of the plan in arrival order, and the ids it sends that are no longer on the day. */
function planEntries(plan: SeatingCheck, day: ReservationRow[], held: Map<string, string[]>, venue: VenueRow, now: number) {
  const sentById = new Map(plan.parties.flatMap((party) => ("id" in party ? [[party.id, party] as const] : [])));
  // A reservation the plan replaces is off the day, as the plan leaves it.
  const replaced = new Map(plan.cancel.map((party) => [party.id, party.expectedVersion]));
  const entries = day.filter((row) => !replaced.has(row.id)).map((row) => storedEntry(row, sentById.get(row.id), held.get(row.id) ?? [], { date: plan.date, venue, now }));
  // Cancelled, finished, moved to another day or changed by someone else since the plan read it.
  const versions = new Map(day.map((row) => [row.id, row.version]));
  const missing = [...[...sentById.keys()].filter((id) => !versions.has(id)), ...[...replaced].filter(([id, version]) => versions.get(id) !== version).map(([id]) => id)];
  for (const party of plan.parties) {
    if (!("id" in party)) entries.push(addedEntry(party, plan.date, venue));
  }
  entries.sort((a, b) => a.start - b.start || (a.ref < b.ref ? -1 : 1));
  return { entries, missing };
}

/** Until when a stored party holds its tables: a party that sits, at least until now. */
const heldUntil = (row: ReservationRow, now: number) => (row.status === "seated" ? Math.max(row.endsAt.getTime(), now) : row.endsAt.getTime());

type Suggested = DaySuggestion | null;

function answerParty(entry: Entry, suggested: Suggested, check: DayCheck, day: CheckedDay) {
  const ceiling = day.venue.overbookingCeiling;
  const seats = suggested?.tables.get(entry.ref) ?? entry.tables;
  const guests = entry.tables.length === 0 ? check.unseatedWith(entry) : 0;
  return {
    ...entry.key,
    time: day.clock(entry.start),
    partySize: entry.size,
    durationMinutes: entry.stay,
    tables: seats,
    moved: seats.join("\0") !== entry.tables.join("\0"),
    joined: suggested?.shared.has(entry.ref) === true,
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
    suggestion: suggested && suggestionOf(suggested, entries),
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
  // Which arrival times are open, and who still sits, depend on the clock. Which answer is chosen never does.
  const now = Date.now();
  const others = rows.filter((row) => row.date !== plan.date);
  const { entries, missing } = planEntries(plan, rows.filter((row) => row.date === plan.date), held, venue, now);
  const taken = others.flatMap((row) =>
    (held.get(row.id) ?? []).map((tableId) => ({ tableId, start: row.startsAt.getTime(), end: heldUntil(row, now) })),
  );
  const room = new DayRoom(layout, entries, taken);
  const laterOnly = plan.rules.otherTimes === "later";
  const day: CheckedDay = { date: plan.date, venue, serviceRows, layout, entries, others, held, room, clock, staff, now, laterOnly };
  const check = new DayCheck(day);
  for (const id of missing) check.note(0, { kind: "reservation_changed", parties: [{ id }], fixes: [] });
  for (const [i, entry] of entries.entries()) check.checkEntry(i, entry);
  const suggested = plan.mode === "suggest" ? suggestDay(room, entries, taken, plan) : null;
  return { ok: true, answer: answerOf(day, check, suggested) };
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
