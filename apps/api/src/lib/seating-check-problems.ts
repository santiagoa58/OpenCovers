import { type LayoutRoom, withinDay } from "./layout-room";
import { lacksTable, unavailableDetails } from "./layouts";
import { serviceReasons, timeReasons } from "./reservation-rules";
import type { Reason, ReservationRow, ServiceRow, VenueRow } from "./reservation-types";
import type { Entry, PartyRef, ProblemBody, SeatingProblem } from "./seating-check-types";
import { type DayRoom, type FixKind, fixesFor, type Slot } from "./seating-fixes";
import { generateSlots, toTimestamp } from "./time";

export const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;

/** A party of the day as the seat counts see it. */
type Visit = { start: number; end: number; size: number };

/** Everything a check of one day reads, once the plan's parties are entries. */
export interface CheckedDay {
  date: string;
  venue: VenueRow;
  serviceRows: ServiceRow[];
  layout: LayoutRoom;
  entries: Entry[];
  /** The stored parties of the neighbouring days. */
  others: ReservationRow[];
  held: Map<string, string[]>;
  room: DayRoom;
  clock: (ms: number) => string;
  /** The plan is a staff member's: its own times are not held to the opening hours (ADR-0033). */
  staff: boolean;
  /** The moment the plan is checked at. */
  now: number;
  /** Another time offered as a way out is only ever later than the party's own. */
  laterOnly: boolean;
}

/** The one to move gives way first: never a seated party, a pinned one only when both are, and else the later arrival. */
function staysPut(party: Entry): number {
  if (party.seated) return 2;
  if (party.pinned) return 1;
  return 0;
}

/** Works out the problems of one day's plan, party by party, and the fixes that would settle each. */
export class DayCheck {
  readonly problems: { at: number; problem: SeatingProblem }[] = [];
  private readonly keys: Map<string, PartyRef>;
  private readonly known: Set<string>;
  private readonly everyone: Visit[];
  private readonly unseated: (Visit & { ref: string })[];
  private open: Slot[] | null = null;
  /** The ways out belong to the party and not to one of its problems, so they are worked out once. */
  private readonly found = new Map<Entry, SeatingProblem["fixes"]>();
  private readonly clashing = new Set<Entry>();

  constructor(private readonly day: CheckedDay) {
    const { entries, others, held, layout } = day;
    this.keys = new Map(entries.map((entry) => [entry.ref, entry.key]));
    this.known = new Set(layout.book.tables.map((table) => table.id));
    this.everyone = [...entries, ...others.map((row) => ({ start: row.startsAt.getTime(), end: row.endsAt.getTime(), size: row.partySize }))];
    this.unseated = [
      ...entries.filter((entry) => entry.tables.length === 0),
      ...others.filter((row) => !held.get(row.id)?.length).map((row) => ({ ref: row.id, start: row.startsAt.getTime(), end: row.endsAt.getTime(), size: row.partySize })),
    ];
  }

  seatsAt(ms: number): number {
    const { layout } = this.day;
    return layout.unitsWith(layout.at(new Date(ms)).changes).reduce((sum, unit) => sum + unit.seats, 0);
  }

  guestsAt(ms: number): number {
    return this.everyone.reduce((sum, party) => (party.start <= ms && ms < party.end ? sum + party.size : sum), 0);
  }

  /** The rule an ordinary booking without a table meets (C24): its guests and those of every such party it overlaps. */
  unseatedWith(entry: Entry): number {
    return this.unseated.reduce((sum, other) => (other.ref === entry.ref || overlaps(other, entry) ? sum + other.size : sum), 0);
  }

  /** Records a problem that no fix settles. */
  note(at: number, problem: SeatingProblem): void {
    this.problems.push({ at, problem });
  }

  /** Every problem of one party, and the clashes it has with the parties after it. */
  checkEntry(i: number, entry: Entry): void {
    const parties = [entry.key];
    if (entry.stale) this.note(entry.start, { kind: "reservation_changed", parties, fixes: [] });
    if (entry.judged) {
      const [reason] = this.refusals(entry, this.day.clock(entry.start), entry.start, true, this.day.staff);
      if (reason) this.report(entry, { kind: "not_bookable", parties, reason }, "time");
    }
    if (entry.tables.length === 0) {
      this.checkUnseated(entry, parties);
      return;
    }
    const gone = entry.tables.filter((id) => !this.known.has(id));
    if (entry.touched && gone.length) {
      this.report(entry, { kind: "table_removed", parties, tables: gone });
      return;
    }
    this.checkLayout(entry, parties, gone.length === 0);
    if (entry.touched) this.checkForeign(entry, parties);
    this.checkClashes(entry, this.day.entries.slice(i + 1));
  }

  /** `asked`: a time chosen by staff, which is the restaurant's own and not held to the opening hours (ADR-0033). */
  private refusals(entry: { size: number; zone: string }, time: string, start: number, newSize: boolean, asked = false): Reason[] {
    const { venue, serviceRows, date } = this.day;
    const request = { date, time, partySize: entry.size, zone: entry.zone, walkIn: false };
    const { service, reasons } = timeReasons(venue, serviceRows, request, new Date(start), this.day.now, asked);
    return newSize ? [...reasons, ...serviceReasons(service, request)] : reasons;
  }

  private slotsFor(entry: Entry): Slot[] {
    const { venue, serviceRows, date } = this.day;
    // Staff may seat a party at any time of the day (ADR-0033), so a time it is offered is the nearest one with a table,
    // not the nearest one guests may book online.
    const { staff } = this.day;
    const windows = staff ? [{ openStart: "00:00", openEnd: "23:59" }] : serviceRows;
    this.open ??= [...new Set(windows.flatMap((s) => generateSlots(s.openStart, s.openEnd, venue.slotIntervalMinutes)))]
      .sort()
      .map((time) => ({ time, start: toTimestamp(date, time, venue.timezone).getTime() }))
      // A time that has passed is no way out: nobody can still arrive then.
      .filter((slot) => slot.start >= this.day.now)
      .filter((slot) => this.refusals({ size: 1, zone: "" }, slot.time, slot.start, false, staff).length === 0);
    const { laterOnly } = this.day;
    return this.open.filter((slot) => (!laterOnly || slot.start > entry.start) && this.refusals(entry, slot.time, slot.start, true, staff).length === 0);
  }

  private keyOf(ref: string): PartyRef {
    const key = this.keys.get(ref);
    if (key === undefined) throw new Error(`A fix names the party ${ref}, which is not in the plan`);
    return key;
  }

  private fixesOf(entry: Entry): SeatingProblem["fixes"] {
    const fixes =
      this.found.get(entry) ??
      fixesFor(this.day.room, entry, this.slotsFor(entry)).map((fix) => ({
        kind: fix.kind,
        edits: fix.edits.map(({ ref, ...edit }) => ({ ...this.keyOf(ref), ...edit })),
      }));
    this.found.set(entry, fixes);
    return fixes;
  }

  private report(entry: Entry, problem: ProblemBody, only?: FixKind): void {
    const fixes = this.fixesOf(entry).filter((fix) => !only || fix.kind === only);
    this.problems.push({ at: entry.start, problem: { ...problem, fixes } as SeatingProblem });
  }

  /** A party without a table is a problem when the plan touched it and the overbooking allowance does not cover it. */
  private checkUnseated(entry: Entry, parties: PartyRef[]): void {
    if (!entry.touched || (!entry.seated && this.unseatedWith(entry) <= this.day.venue.overbookingCeiling)) return;
    const peak = [entry.start, ...this.everyone.map((p) => p.start).filter((ms) => ms > entry.start && ms < entry.end)]
      .map((at) => ({ at, guests: this.guestsAt(at), seats: this.seatsAt(at) }))
      .reduce((most, moment) => {
        const more = moment.guests - moment.seats - (most.guests - most.seats);
        return more > 0 || (more === 0 && moment.at < most.at) ? moment : most;
      });
    if (peak.guests > peak.seats) {
      this.report(entry, { kind: "not_enough_seats", parties, time: this.day.clock(peak.at), guests: peak.guests, seats: peak.seats });
    } else {
      this.report(entry, { kind: "no_table", parties });
    }
  }

  /** The layout on during the visit offers the tables, and they seat the party. */
  private checkLayout(entry: Entry, parties: PartyRef[], allThere: boolean): void {
    const { layout, clock } = this.day;
    const [startsAt, endsAt] = [new Date(entry.start), new Date(entry.end)];
    // A party that sits stays at its tables whatever the layout, and so does any other until the plan resettles it.
    const stays = entry.seated && !entry.relocated;
    const stranded = !stays && allThere && lacksTable(layout, entry.tables, { startsAt, endsAt, partySize: entry.size });
    const offered = layout.seatsDuring(entry.tables, startsAt, endsAt);
    if (stranded && offered === null) {
      const why = layout.whyUnavailable(entry.tables, startsAt, endsAt);
      const { tables: refused } = unavailableDetails(layout, why);
      const until = withinDay(layout.book.services, why[0].until, startsAt, layout.book.timezone);
      this.report(entry, {
        kind: "table_unavailable", parties, tables: refused.map((table) => table.id), reason: refused[0].reason,
        ...(refused[0].with ? { with: refused[0].with } : {}),
        until: until && clock(until.getTime()),
      });
    }
    const seats = offered ?? layout.book.tables.filter((table) => entry.tables.includes(table.id)).reduce((sum, table) => sum + table.seats, 0);
    if ((entry.touched || (stranded && offered !== null)) && seats < entry.size) {
      this.report(entry, { kind: "table_too_small", parties, tables: entry.tables, seats, guests: entry.size });
    }
  }

  /** A table the plan gives the party is held then by a party of another day. */
  private checkForeign(entry: Entry, parties: PartyRef[]): void {
    const { room, clock } = this.day;
    const foreign = entry.tables.flatMap((id) => room.holders(id, entry, []).filter((hold) => hold.ref === null).map((hold) => ({ id, ...hold })));
    if (!foreign.length) return;
    this.report(entry, {
      kind: "table_held", parties, tables: [...new Set(foreign.map((hold) => hold.id))],
      from: clock(Math.min(...foreign.map((hold) => hold.start))), to: clock(Math.max(...foreign.map((hold) => hold.end))),
    });
  }

  private checkClashes(entry: Entry, later: Entry[]): void {
    const { clock } = this.day;
    for (const next of later) {
      if (!(entry.touched || next.touched) || !overlaps(entry, next)) continue;
      const shared = entry.tables.filter((id) => next.tables.includes(id));
      if (!shared.length) continue;
      const [target, other] = staysPut(entry) < staysPut(next) ? [entry, next] : [next, entry];
      if (this.clashing.has(target)) continue;
      this.clashing.add(target);
      this.report(target, {
        kind: "table_clash", parties: [target.key, other.key], tables: shared,
        from: clock(Math.max(entry.start, next.start)), to: clock(Math.min(entry.end, next.end)),
      });
    }
  }
}
