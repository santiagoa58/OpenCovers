import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

/** Which tables a party of this size could have at that time, under the floor layout on then. Not asked without a time and a size. */
export function useTableAvailability(venueId: string, at: { date: string; time: string; partySize: number } | null) {
  return useQuery({
    queryKey: ["table-availability", venueId, at?.date, at?.time, at?.partySize],
    queryFn: () => api.getTableAvailability(venueId, at?.date ?? "", at?.time ?? "", at?.partySize ?? 1),
    enabled: at !== null,
    placeholderData: keepPreviousData,
  });
}
