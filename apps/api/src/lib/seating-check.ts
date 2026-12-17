import { and, eq, gt, inArray, lt } from "drizzle-orm";
import { z } from "zod";
import { reservations, services, tableAllocations, tables, venues } from "../db/schema";
import { ACTIVE_STATUSES, serviceReasons, timeReasons, type Db, type Reason } from "./reservations";
import { DayRoom, fixesFor, type DayParty, type FixEdit, type FixKind, type Slot } from "./seating-fixes";
import { PLAN_PARTIES, planClientId, planDate, planPartySize, planStay, planTables, planTime } from "./seating-plan";
import { SEAT_FIRST, suggestTables } from "./seating-suggest";
import { addDays, formatTime, generateSlots, toTimestamp } from "./time";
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

type PartyRef = { id: string } | { clientId: string };

export type SeatingProblem = { parties: PartyRef[]; fixes: { kind: FixKind; edits: (PartyRef & Omit<FixEdit, "ref">)[] }[] } & (
  | { kind: "no_table" }
  | { kind: "not_enough_seats"; time: string; guests: number; seats: number }
  /** Names the party that should give way and the first one it meets. However many it meets, its fixes settle them all. */
  | { kind: "table_clash"; tables: string[]; from: string; to: string }
  /** Held by a reservation of another day, such as one from last night that runs past midnight. */
  | { kind: "table_held"; tables: string[]; from: string; to: string }
  | { kind: "table_too_small"; tables: string[]; seats: number; guests: number }
  | { kind: "table_removed"; tables: string[] }
  | { kind: "not_bookable"; reason: Reason }
  | { kind: "reservation_changed" }
);

export interface SeatingAnswer {
  parties: (PartyRef & {
    time: string;
    partySize: number;
    durationMinutes: number;
    tables: string[];
    /** In a suggestion: its tables differ from the plan as sent. */
    moved: boolean;
    /** Without a table, and within the venue's overbooking allowance at that time. */
    overbooking: { guests: number; ceiling: number } | null;
  })[];
  problems: SeatingProblem[];
  summary: { parties: number; guests: number; busiest: { time: string; guests: number; seats: number } | null };
  suggestion: { complete: boolean } | null;
}

interface Entry extends DayParty {
  key: PartyRef;
  /** The plan puts it somewhere other than where it is stored, or it is new. */
  touched: boolean;
  /** Its arrival or its size is the plan's, so the venue's booking rules apply to it. */
  judged: boolean;
  stale: boolean;
}

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;

/**
 * Says what stops a plan for one day from being applied, what would settle each problem, and, when asked, where
 * everyone could sit. It writes nothing. It reads the stored day at one moment, so `applySeatingPlan` still has the
 * last word.
 */
export async function checkSeatingPlan(
  db: Db,
  venueId: string,
  plan: SeatingCheck,
): Promise<{ ok: true; answer: SeatingAnswer } | { ok: false; code: "venue_not_found" }> {
  const stored = await db.transaction((tx) => readDay(tx, venueId, plan.date), {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
  if (!stored) return { ok: false, code: "venue_not_found" };
  const { venue, serviceRows, room: catalog, rows, held } = stored;
  const clock = (ms: number) => formatTime(new Date(ms), venue.timezone);

  const day = rows.filter((row) => row.date === plan.date);
  const others = rows.filter((row) => row.date !== plan.date);
  const entries: Entry[] = [];
  const problems: { at: number; problem: SeatingProblem }[] = [];

  const sentById = new Map(plan.parties.flatMap((party) => ("id" in party ? [[party.id, party] as const] : [])));
  for (const row of day) {
    const sent = sentById.get(row.id);
    const before = held.get(row.id) ?? [];
    const partySize = sent?.partySize ?? row.partySize;
    const seats = sent?.tables ?? before;
    const timeChanged = sent?.time !== undefined && sent.time !== clock(row.startsAt.getTime());
    const start = timeChanged ? toTimestamp(plan.date, sent!.time!, venue.timezone).getTime() : row.startsAt.getTime();
    const end = start + (sent?.durationMinutes !== undefined ? sent.durationMinutes * MINUTE : row.endsAt.getTime() - row.startsAt.getTime());
    const moved = [...seats].sort().join("\0") !== [...before].sort().join("\0");
    entries.push({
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
      touched: timeChanged || moved || partySize !== row.partySize || end - start !== row.endsAt.getTime() - row.startsAt.getTime(),
      stale: sent !== undefined && sent.expectedVersion !== row.version,
    });
  }
  // Cancelled, finished or moved to another day by someone else since the plan read it.
  const present = new Set(day.map((row) => row.id));
  for (const id of sentById.keys()) {
    if (!present.has(id)) problems.push({ at: 0, problem: { kind: "reservation_changed", parties: [{ id }], fixes: [] } });
  }
  for (const party of plan.parties) {
    if ("id" in party) continue;
    const start = toTimestamp(plan.date, party.time, venue.timezone).getTime();
    const minutes = party.durationMinutes ?? turnMinutes(venue.turnTimes, party.partySize);
    const seats = party.tables ?? [];
    entries.push({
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
      touched: true,
      stale: false,
    });
  }
  entries.sort((a, b) => a.start - b.start || (a.ref < b.ref ? -1 : 1));

  const keys = new Map(entries.map((entry) => [entry.ref, entry.key]));
  const taken = others.flatMap((row) =>
    (held.get(row.id) ?? []).map((tableId) => ({ tableId, start: row.startsAt.getTime(), end: row.endsAt.getTime() })),
  );
  const room = new DayRoom(catalog, entries, taken);
  const seatsById = new Map(catalog.map((table) => [table.id, table.seats]));
  const totalSeats = catalog.reduce((sum, table) => sum + table.seats, 0);
  const everyone = [...entries, ...others.map((row) => ({ start: row.startsAt.getTime(), end: row.endsAt.getTime(), size: row.partySize }))];
  const guestsAt = (ms: number) => everyone.reduce((sum, party) => (party.start <= ms && ms < party.end ? sum + party.size : sum), 0);

  const refusals = (entry: { size: number; zone: string }, time: string, start: number, newSize: boolean): Reason[] => {
    const request = { date: plan.date, time, partySize: entry.size, zone: entry.zone, walkIn: false };
    const { service, reasons } = timeReasons(venue, serviceRows, request, new Date(start), now);
    return newSize ? [...reasons, ...serviceReasons(service, request)] : reasons;
  };
  // Which arrival times are open depends on the clock, as for any booking. Which answer is chosen never does.
  const now = Date.now();
  let open: Slot[] | null = null;
  const slotsFor = (entry: Entry): Slot[] => {
    open ??= [...new Set(serviceRows.flatMap((s) => generateSlots(s.openStart, s.openEnd, venue.slotIntervalMinutes)))]
      .sort()
      .map((time) => ({ time, start: toTimestamp(plan.date, time, venue.timezone).getTime() }))
      .filter((slot) => refusals({ size: 1, zone: "" }, slot.time, slot.start, false).length === 0);
    return open.filter((slot) => refusals(entry, slot.time, slot.start, true).length === 0);
  };
  /** The ways out belong to the party and not to one of its problems, so they are worked out once. */
  const found = new Map<Entry, SeatingProblem["fixes"]>();
  const fixesOf = (entry: Entry) => {
    const fixes =
      found.get(entry) ??
      fixesFor(room, entry, slotsFor(entry)).map((fix) => ({ kind: fix.kind, edits: fix.edits.map(({ ref, ...edit }) => ({ ...keys.get(ref)!, ...edit })) }));
    found.set(entry, fixes);
    return fixes;
  };
  const report = (entry: Entry, problem: SeatingProblem extends infer P ? (P extends unknown ? Omit<P, "fixes"> : never) : never, only?: FixKind) => {
    const fixes = fixesOf(entry).filter((fix) => !only || fix.kind === only);
    problems.push({ at: entry.start, problem: { ...problem, fixes } as SeatingProblem });
  };

  const unseated = [
    ...entries.filter((entry) => entry.tables.length === 0),
    ...others.filter((row) => !held.get(row.id)?.length).map((row) => ({ ref: row.id, start: row.startsAt.getTime(), end: row.endsAt.getTime(), size: row.partySize })),
  ];
  /** The rule an ordinary booking without a table meets (C24): its guests and those of every such party it overlaps. */
  const unseatedWith = (entry: Entry) =>
    unseated.reduce((sum, other) => (other.ref === entry.ref || overlaps(other, entry) ? sum + other.size : sum), 0);

  const clashing = new Set<Entry>();
  for (const [i, entry] of entries.entries()) {
    const parties = [entry.key];
    if (entry.stale) problems.push({ at: entry.start, problem: { kind: "reservation_changed", parties, fixes: [] } });
    if (entry.judged) {
      const [reason] = refusals(entry, clock(entry.start), entry.start, true);
      if (reason) report(entry, { kind: "not_bookable", parties, reason }, "time");
    }
    if (entry.tables.length === 0) {
      if (!entry.touched || (!entry.seated && unseatedWith(entry) <= venue.overbookingCeiling)) continue;
      const peak = [entry.start, ...everyone.map((p) => p.start).filter((ms) => ms > entry.start && ms < entry.end)]
        .map((at) => ({ at, guests: guestsAt(at) }))
        .reduce((most, moment) => (moment.guests > most.guests || (moment.guests === most.guests && moment.at < most.at) ? moment : most));
      if (peak.guests > totalSeats) report(entry, { kind: "not_enough_seats", parties, time: clock(peak.at), guests: peak.guests, seats: totalSeats });
      else report(entry, { kind: "no_table", parties });
      continue;
    }
    const gone = entry.tables.filter((id) => !seatsById.has(id));
    if (entry.touched && gone.length) {
      report(entry, { kind: "table_removed", parties, tables: gone });
      continue;
    }
    const seats = entry.tables.reduce((sum, id) => sum + (seatsById.get(id) ?? 0), 0);
    if (entry.touched && seats < entry.size) {
      report(entry, { kind: "table_too_small", parties, tables: entry.tables, seats, guests: entry.size });
    }
    if (entry.touched) {
      const foreign = entry.tables.flatMap((id) => room.holders(id, entry, []).filter((hold) => hold.ref === null).map((hold) => ({ id, ...hold })));
      if (foreign.length) {
        report(entry, {
          kind: "table_held", parties, tables: [...new Set(foreign.map((hold) => hold.id))],
          from: clock(Math.min(...foreign.map((hold) => hold.start))), to: clock(Math.max(...foreign.map((hold) => hold.end))),
        });
      }
    }
    for (const later of entries.slice(i + 1)) {
      if (!(entry.touched || later.touched) || !overlaps(entry, later)) continue;
      const shared = entry.tables.filter((id) => later.tables.includes(id));
      if (!shared.length) continue;
      // The one to move: never a seated party, a pinned one only when both are, and else the later arrival.
      const gives = (party: Entry) => (party.seated ? 2 : party.pinned ? 1 : 0);
      const [target, other] = gives(entry) < gives(later) ? [entry, later] : [later, entry];
      if (clashing.has(target)) continue;
      clashing.add(target);
      report(target, {
        kind: "table_clash", parties: [target.key, other.key], tables: shared,
        from: clock(Math.max(entry.start, later.start)), to: clock(Math.min(entry.end, later.end)),
      });
    }
  }

  const suggested =
    plan.mode === "suggest"
      ? suggestTables(entries.map((entry) => ({ ...entry, fixed: entry.seated || entry.pinned })), catalog, taken, plan.seatFirst)
      : null;
  const moments = entries.map((entry) => ({ at: entry.start, guests: guestsAt(entry.start) }));
  const busiest = moments.reduce<(typeof moments)[number] | null>((most, moment) => (!most || moment.guests > most.guests ? moment : most), null);

  return {
    ok: true,
    answer: {
      parties: entries.map((entry) => {
        const seats = suggested?.tables.get(entry.ref) ?? entry.tables;
        const guests = entry.tables.length === 0 ? unseatedWith(entry) : 0;
        return {
          ...entry.key,
          time: clock(entry.start),
          partySize: entry.size,
          durationMinutes: Math.round((entry.end - entry.start) / MINUTE),
          tables: seats,
          moved: seats.join("\0") !== entry.tables.join("\0"),
          overbooking: entry.tables.length === 0 && guests <= venue.overbookingCeiling ? { guests, ceiling: venue.overbookingCeiling } : null,
        };
      }),
      problems: problems.sort((a, b) => a.at - b.at).map(({ problem }) => problem),
      summary: {
        parties: entries.length,
        guests: entries.reduce((sum, entry) => sum + entry.size, 0),
        busiest: busiest && { time: clock(busiest.at), guests: busiest.guests, seats: totalSeats },
      },
      suggestion: suggested && { complete: suggested.complete },
    },
  };
}

/** The stored day, with whatever a neighbouring day leaves on its tables. */
async function readDay(exec: Pick<Db, "select">, venueId: string, date: string) {
  const [venue] = await exec.select().from(venues).where(eq(venues.id, venueId)).limit(1);
  if (!venue) return null;
  const serviceRows = await exec.select().from(services).where(eq(services.venueId, venueId));
  const room = await exec
    .select({ id: tables.id, name: tables.name, seats: tables.seats, zone: tables.zone })
    .from(tables)
    .where(eq(tables.venueId, venueId));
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
  return { venue, serviceRows, room, rows, held };
}
