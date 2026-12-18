import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

/** Every list that shows a reservation, a table or a free slot of this venue. */
function useInvalidateReservations(venueId: string) {
  const queryClient = useQueryClient();
  return useCallback(() => {
    // TODO(agenda): "reserved-days" (the calendar dots) and "days-to-plan" are not read again. Cancelling the last
    // booking of a day leaves its dot and its plan entry for up to 30 seconds. Add both keys here.
    for (const key of ["agenda", "floor", "availability", "table-availability", "preshift", "reservation", "pacing", "waitlist", "layouts"]) {
      void queryClient.invalidateQueries({ queryKey: [key, venueId] });
    }
  }, [queryClient, venueId]);
}

/**
 * Runs one change: counts it as pending while it works, tells `onError` when it fails and refetches the lists when
 * it settles, so a refused change goes back to what the server holds.
 */
export function useRunAction(venueId: string) {
  const invalidate = useInvalidateReservations(venueId);
  const [busy, setBusy] = useState(0);

  const run = useCallback(
    async (work: () => Promise<unknown>, onError: (err: unknown) => void): Promise<boolean> => { // i18n-ok
      setBusy((n) => n + 1);
      try {
        await work();
        return true;
      } catch (err) {
        onError(err);
        return false;
      } finally {
        setBusy((n) => n - 1);
        invalidate();
      }
    },
    [invalidate],
  );

  return { run, invalidate, pending: busy > 0 };
}
