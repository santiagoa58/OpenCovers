import type { LayoutChanges, Reservation, Table } from "@/lib/api";

/** Potential overlaps when the existing reservations are evaluated using a target seating duration.
 * The app does not silently extend stored reservations when the venue's duration setting changes. */
export interface PlanningConflict {
  tableId: string;
  tableName: string;
  earlier: Reservation;
  later: Reservation;
  overlapMinutes: number;
}
const ACTIVE = new Set(["booked", "seated"]);
function toMinutes(clock: string): number {
  const [hours, minutes] = clock.split(":").map(Number);
  return hours * 60 + minutes;
}
export function bookingMinutes(turnTimes: { upTo: number; minutes: number }[] | undefined, partySize: number): number {
  if (!turnTimes?.length) return 120;
  return (turnTimes.find((rule) => rule.upTo >= partySize) ?? turnTimes[turnTimes.length - 1]).minutes;
}

/** Existing bookings have their own end times. Never claim they conflict by replacing those with today's policy. */
export function allocatedMinutes(reservation: Reservation, turnTimes: { upTo: number; minutes: number }[] | undefined): number {
  return reservation.durationMinutes && reservation.durationMinutes > 0
    ? reservation.durationMinutes
    : bookingMinutes(turnTimes, reservation.partySize);
}

export interface TightTurnover {
  tableId: string;
  tableName: string;
  earlier: Reservation;
  later: Reservation;
}

/** One reservation ends exactly when the next starts: no time for clearing or guests staying late. */
export function tightTurnovers(
  reservations: Reservation[],
  tables: Table[],
  turnTimes: { upTo: number; minutes: number }[] | undefined,
): TightTurnover[] {
  const names = new Map(tables.map((t) => [t.id, t.name]));
  const byTable = new Map<string, Reservation[]>();
  for (const r of reservations) {
    if (!ACTIVE.has(r.status)) continue;
    for (const id of r.tables ?? []) {
      const rows = byTable.get(id) ?? [];
      rows.push(r);
      byTable.set(id, rows);
    }
  }
  const result: TightTurnover[] = [];
  for (const [id, entries] of byTable) {
    entries.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
    for (let i = 0; i + 1 < entries.length; i++) {
      const earlier = entries[i];
      const later = entries[i + 1];
      const dayOffset = Math.round((Date.parse(later.date + "T00:00:00Z") - Date.parse(earlier.date + "T00:00:00Z")) / 60_000);
      if (toMinutes(earlier.time) + allocatedMinutes(earlier, turnTimes) === dayOffset + toMinutes(later.time)) {
        result.push({ tableId: id, tableName: names.get(id) ?? id, earlier, later });
      }
    }
  }
  return result.sort((a, b) => a.later.time.localeCompare(b.later.time) || a.tableName.localeCompare(b.tableName));
}

export function planningConflicts(
  reservations: Reservation[],
  tables: Table[],
  turnTimes: { upTo: number; minutes: number }[] | undefined,
): PlanningConflict[] {
  const names = new Map(tables.map((table) => [table.id, table.name]));
  const byTable = new Map<string, Reservation[]>();
  for (const reservation of reservations) {
    if (!ACTIVE.has(reservation.status)) continue;
    for (const table of reservation.tables ?? []) {
      const entries = byTable.get(table) ?? [];
      entries.push(reservation);
      byTable.set(table, entries);
    }
  }
  const result: PlanningConflict[] = [];
  for (const [tableId, entries] of byTable) {
    entries.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
    for (let i = 0; i < entries.length; i++) {
      const current = entries[i];
      const start = toMinutes(current.time);
      const end = start + allocatedMinutes(current, turnTimes);
      for (let j = i + 1; j < entries.length; j++) {
        const later = entries[j];
        const dayOffset = Math.round((Date.parse(later.date + "T00:00:00Z") - Date.parse(current.date + "T00:00:00Z")) / 60000);
        const laterStart = dayOffset + toMinutes(later.time);
        if (laterStart >= end) break;
        result.push({
          tableId,
          tableName: names.get(tableId) ?? tableId,
          earlier: current,
          later,
          overlapMinutes: end - laterStart,
        });
      }
    }
  }
  return result.sort((a, b) => a.later.time.localeCompare(b.later.time) || a.tableName.localeCompare(b.tableName));
}

// Counts simultaneous parties, not guests: a venue cannot seat more separate parties than tables
// without explicitly agreed table sharing, even if the total guest count is below seat capacity.
export const peakSimultaneousParties = (reservations: Reservation[], turnTimes: { upTo: number; minutes: number }[] | undefined): number =>
  busiestMoment(reservations, turnTimes).length;

/** The parties there at the first moment with the most of them. The last one in the list is the one that arrives then. */
export function busiestMoment(
  reservations: Reservation[],
  turnTimes: { upTo: number; minutes: number }[] | undefined,
): Reservation[] {
  const events = reservations
    .filter((r) => ACTIVE.has(r.status))
    .flatMap((reservation) => {
      const start = Date.parse(reservation.date + "T00:00:00Z") / 60000 + toMinutes(reservation.time);
      return [
        { minute: start, arrives: true, reservation },
        { minute: start + allocatedMinutes(reservation, turnTimes), arrives: false, reservation },
      ];
    });
  // An end at 18:00 does not overlap a new reservation starting at 18:00.
  events.sort((a, b) => a.minute - b.minute || Number(a.arrives) - Number(b.arrives));
  let there: Reservation[] = [];
  let busiest = there;
  for (const { arrives, reservation } of events) {
    there = arrives ? [...there, reservation] : there.filter((other) => other.id !== reservation.id);
    if (there.length > busiest.length) busiest = there;
  }
  return busiest;
}

/**
 * How many parties can have a table of their own under a floor layout: its tables, with joined ones as one, and any
 * other that a party there holds. `parties` are the ones there at that time.
 */
export function tablesInRoom(tables: Table[], changes: LayoutChanges, parties: Reservation[]): number {
  const holders = (ids: string[]) => parties.filter((party) => party.tables?.some((id) => ids.includes(id))).length;
  const joined = changes.joins.flatMap((join) => join.tables);
  const apart = tables.filter(({ id, layoutOnly }) => {
    if (joined.includes(id)) return false;
    return holders([id]) > 0 || (layoutOnly ? changes.extra.includes(id) : !changes.closed.includes(id));
  });
  return apart.length + changes.joins.reduce((sum, join) => sum + Math.max(1, holders(join.tables)), 0);
}
