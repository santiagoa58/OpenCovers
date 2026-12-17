import type { Reservation } from "@/lib/api";

/** Minutes since midnight of an HH:MM time. */
export const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clock = (total: number) => {
  const m = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** A booked party is late once it is this long past its time. */
export const LATE_AFTER_MINUTES = 10;
/** The list shows the parties due from this long before the moment to this long after it. */
export const WINDOW_BEFORE = 120;
export const WINDOW_AFTER = 180;

/** The parties the list shows at `time`: the seated ones, and the booked ones that are due, late or never arrived. */
export function shownInService(reservations: Reservation[], time: string): number {
  const now = minutes(time);
  return reservations.filter((r) => r.status === "seated" || (r.status === "booked" && minutes(r.time) <= now + WINDOW_AFTER)).length;
}

/** When the table is due back: the arrival time plus the minutes the engine holds it. */
export function dueBack(reservation: Reservation): string | null {
  return reservation.durationMinutes ? clock(minutes(reservation.time) + reservation.durationMinutes) : null;
}

/** The parties of the moment, as the list groups them. */
export function serviceGroups(reservations: Reservation[], time: string) {
  const now = minutes(time);
  const booked = reservations.filter((r) => r.status === "booked");
  return {
    arriving: booked.filter((r) => minutes(r.time) >= now - WINDOW_BEFORE && minutes(r.time) <= now + WINDOW_AFTER),
    // A party two hours past its time has not been seated or marked: it stays in sight until someone decides.
    missed: booked.filter((r) => minutes(r.time) < now - WINDOW_BEFORE),
    later: booked.filter((r) => minutes(r.time) > now + WINDOW_AFTER).length,
    seated: reservations.filter((r) => r.status === "seated"),
  };
}

/** The booked parties nearest `now`, up to eight, in the order they are due. */
export function arrivingNear(reservations: Reservation[], now: number): Reservation[] {
  return reservations
    .filter((r) => r.status === "booked")
    .sort((a, b) => Math.abs(minutes(a.time) - now) - Math.abs(minutes(b.time) - now))
    .slice(0, 8)
    .sort((a, b) => a.time.localeCompare(b.time));
}
