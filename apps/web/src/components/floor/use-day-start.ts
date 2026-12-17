import { isActive } from "@/components/agenda/agenda-list";
import { useAgenda } from "@/hooks/use-agenda";
import type { FloorMoment } from "@/lib/url-state";

/**
 * The moment the floor shows. On a day that is not today, with no time picked, the room starts at the day's first
 * reservation, not at the clock of a moment when nobody is booked. Today, live, and a time somebody picked are left as they are.
 */
export function useDayStart(venueId: string, moment: FloorMoment): FloorMoment {
  const agenda = useAgenda(venueId, moment.date);
  if (moment.live || moment.pinned) return moment;
  const first = (agenda.data?.reservations ?? []).filter(isActive).map((reservation) => reservation.time).sort()[0];
  return first ? { ...moment, time: first } : moment;
}
