import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { unsavedChanges, daysToPlan } from "@/components/plan-list/days-to-plan";
import { api } from "@/lib/api";
import { MAX_ADVANCE_DAYS_MAX } from "@/lib/booking-policy";
import { shiftIso, todayIso } from "@/lib/date";
import { planKey, useSeatingStore } from "@/stores/seating-store";

/**
 * The days from today on to open a seating plan for: those with reservations, and those with changes this device
 * keeps unsaved. The reservations are read up to the furthest day a booking can be taken for; the engine sets no
 * limit of its own on a search.
 */
export function useDaysToPlan(venueId: string) {
  const today = todayIso();
  const reservations = useQuery({
    queryKey: ["days-to-plan", venueId, today],
    queryFn: () => api.searchReservations(venueId, today, shiftIso(today, MAX_ADVANCE_DAYS_MAX + 1)),
  });
  const entries = useSeatingStore((state) => state.entries);
  const days = useMemo(() => {
    const unsaved = new Map<string, number>();
    for (const [key, entry] of Object.entries(entries)) {
      // The key is the restaurant's id and the day; the day is the last ten characters.
      if (key.startsWith(planKey(venueId, ""))) unsaved.set(key.slice(-10), unsavedChanges(entry));
    }
    return daysToPlan(reservations.data?.reservations ?? [], unsaved, today);
  }, [reservations.data, entries, venueId, today]);
  return { days, query: reservations };
}
