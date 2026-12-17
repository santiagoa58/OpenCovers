import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { SHARED_WITH_THE_TEAM } from "@/lib/query-client";

/** The parties waiting today, or on another `date`. */
export function useWaitlist(venueId: string | null, date?: string) {
  return useQuery({
    queryKey: date ? ["waitlist", venueId, date] : ["waitlist", venueId],
    queryFn: () => api.listWaitlist(venueId as string, date),
    enabled: Boolean(venueId),
    ...SHARED_WITH_THE_TEAM,
  });
}
