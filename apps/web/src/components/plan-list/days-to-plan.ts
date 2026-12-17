import { isActive, withoutTable } from "@/components/agenda/agenda-list";
import type { Reservation } from "@/lib/api";
import { countChanges, type Plan } from "@/lib/seating-draft";

/** A day that has reservations to seat, or a plan this device keeps unsaved changes for. */
export interface DayToPlan {
  date: string;
  reservations: number;
  guests: number;
  /** Booked or seated parties that have no table. */
  withoutTable: number;
  /** Changes of the plan kept on this device that are not saved yet. */
  unsaved: number;
}

/** A plan that was sent and never answered is still unsaved work, even when it holds no change here. */
export const unsavedChanges = (entry: { plan: Plan; sent: unknown }): number => (entry.sent ? Math.max(countChanges(entry.plan), 1) : countChanges(entry.plan));

/** The days from `today` on that have reservations or unsaved changes, soonest first. */
export function daysToPlan(reservations: Reservation[], unsaved: ReadonlyMap<string, number>, today: string): DayToPlan[] {
  const days = new Map<string, DayToPlan>();
  const day = (date: string) => {
    const known = days.get(date);
    if (known) return known;
    const created = { date, reservations: 0, guests: 0, withoutTable: 0, unsaved: unsaved.get(date) ?? 0 };
    days.set(date, created);
    return created;
  };
  for (const reservation of reservations) {
    if (reservation.date < today || !isActive(reservation)) continue;
    const one = day(reservation.date);
    one.reservations += 1;
    one.guests += reservation.partySize;
    if (withoutTable(reservation)) one.withoutTable += 1;
  }
  for (const [date, changes] of unsaved) {
    if (date >= today && changes > 0) day(date);
  }
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}
