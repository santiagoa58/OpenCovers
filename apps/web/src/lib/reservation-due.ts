import { nowTime, todayIso } from "@/lib/date";

type Due = { date: string; time: string };

/** A party is seated from its own day on (the venue's day), so one that comes early that day still sits. */
export function seatableNow(reservation: { date: string }): boolean {
  return reservation.date <= todayIso();
}

/** A party is a no-show only once its time has come. */
export function noShowDue(reservation: Due): boolean {
  const today = todayIso();
  return reservation.date < today || (reservation.date === today && reservation.time <= nowTime());
}
