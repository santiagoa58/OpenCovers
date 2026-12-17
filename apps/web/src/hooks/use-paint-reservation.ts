import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PAINTED, paintQuery } from "./reservation-paint";

/**
 * The screen answers the tap at once: the lists and the plan show the new status before the server confirms it.
 * Every action refetches when it settles, so a refused change goes back to what the server holds.
 */
export function usePaintReservation(venueId: string) {
  const queryClient = useQueryClient();
  return useCallback(
    (id: string, status: string) => {
      for (const area of PAINTED) {
        for (const [key, data] of queryClient.getQueriesData({ queryKey: [area, venueId] })) {
          const painted = paintQuery(key, data, id, status);
          if (painted !== data) queryClient.setQueryData(key, painted);
        }
      }
    },
    [queryClient, venueId],
  );
}
