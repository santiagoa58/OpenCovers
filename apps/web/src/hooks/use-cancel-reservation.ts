import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import { defer } from "@/lib/deferred";
import { errorMessage } from "@/lib/error-message";
import type { ActionTarget } from "./reservation-action-target";
import { CANCEL_KIND, PAINTED, cancelId, overlayWaitingCancels } from "./reservation-paint";

/**
 * Cancelling is the one change the engine cannot take back, so it is not sent at once: the screen shows it
 * cancelled, the toast offers Undo, and the request leaves when that window closes (`lib/deferred.ts`).
 */
export function useCancelReservation(venueId: string, paint: (id: string, status: string) => void, invalidate: () => void) {
  const queryClient = useQueryClient();
  return useCallback(
    (target: ActionTarget): Promise<boolean> => {
      overlayWaitingCancels(queryClient);
      const name = target.guest?.name;
      // What the screens hold now, to put back if the person presses Undo or the server refuses.
      const before = PAINTED.flatMap((area) => queryClient.getQueriesData({ queryKey: [area, venueId] }));
      const restore = () => {
        for (const [key, data] of before) queryClient.setQueryData(key, data);
        invalidate();
      };
      paint(target.id, "cancelled");
      defer({
        id: cancelId(target.id),
        kind: CANCEL_KIND,
        target: target.id,
        message: name ? t("undo.cancelledNamed", { name }) : t("agenda.cancelled"),
        send: ({ keepalive }) => api.cancelReservation(venueId, target.id, { keepalive }),
        onUndo: () => {
          restore();
          toast.info(name ? t("undo.cancelUndoneNamed", { name }) : t("undo.cancelUndone"));
        },
        onSent: invalidate,
        onFailed: (err) => {
          restore();
          toast.error(errorMessage(err, name ? t("undo.cancelFailedNamed", { name }) : t("agenda.cancelFailed")));
        },
      });
      // The caller closes its dialog now: from the person's side the reservation is cancelled.
      return Promise.resolve(true);
    },
    [queryClient, paint, invalidate, venueId],
  );
}
