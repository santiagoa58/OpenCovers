import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

const LIVE_REFRESH_MS = 20_000;

/**
 * The room at one instant. `live` asks the server for the room as it is now (its own clock, seated parties included)
 * and keeps asking, so a floor plan left open during service stays true. Otherwise it is the snapshot of `date`, `time`.
 */
export function useFloor(venueId: string | null, date?: string, time?: string, live = false) {
  return useQuery({
    queryKey: live ? ["floor", venueId, "live"] : ["floor", venueId, date, time],
    queryFn: () => (live ? api.getFloorPlan(venueId as string) : api.getFloorPlan(venueId as string, date, time)),
    enabled: Boolean(venueId),
    refetchInterval: live ? LIVE_REFRESH_MS : false,
    placeholderData: keepPreviousData,
  });
}
