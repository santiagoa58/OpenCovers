import { useQuery } from "@tanstack/react-query";
import { isActive } from "@/components/agenda/agenda-list";
import { api } from "@/lib/api";
import { toIsoDate } from "@/lib/date";

/** The first day of the month after `month` ("2026-12" gives "2027-01-01"). */
const nextMonthStart = (month: string): string => {
  const [year, number] = month.split("-").map(Number);
  return toIsoDate(new Date(year, number, 1));
};

/**
 * The days of one month ("2026-12") that have reservations, for the calendar to mark. Nothing is asked until a
 * month is shown, and a restaurant that is not known has none.
 */
export function useReservedDays(venueId: string | null, month: string | null): ReadonlySet<string> {
  const { data } = useQuery({
    queryKey: ["reserved-days", venueId, month],
    queryFn: () => api.searchReservations(venueId as string, `${month}-01`, nextMonthStart(month as string)),
    enabled: Boolean(venueId && month),
  });
  return new Set((data?.reservations ?? []).filter(isActive).map((reservation) => reservation.date));
}
