import { useAnnounceChanges } from "./use-announce-changes";
import { useCancelReservation } from "./use-cancel-reservation";
import { useDeleteReservations } from "./use-delete-reservations";
import { usePaintReservation } from "./use-paint-reservation";
import { useRunAction } from "./use-run-action";
import { useSetStatus } from "./use-set-status";
import { useSetTables } from "./use-set-tables";

/**
 * The changes staff make to a reservation during service, the same from the agenda, the floor plan and the
 * reservation panel. Each one says what happened and offers Undo, because a wrong tap mid-service is normal.
 */
export function useReservationActions(venueId: string) {
  const { run, invalidate, pending } = useRunAction(venueId);
  const paint = usePaintReservation(venueId);
  const setStatus = useSetStatus(venueId, run, paint);
  const setTables = useSetTables(venueId, run);
  const cancel = useCancelReservation(venueId, paint, invalidate);
  const { announceCreated, announceEdited } = useAnnounceChanges(venueId, run);
  const { remove, deleting } = useDeleteReservations(venueId, invalidate);

  return { setStatus, setTables, cancel, remove, deleting, announceCreated, announceEdited, invalidate, pending };
}
