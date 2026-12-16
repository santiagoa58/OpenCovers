import { useCallback } from "react";
import { toast } from "@/lib/toast";
import { t, type MessageKey } from "@/i18n";
import { api } from "@/lib/api";
import { flushDeferredChange } from "@/lib/deferred";
import { errorMessage, isApiError } from "@/lib/error-message";
import type { ActionTarget } from "./reservation-action-target";
import { cancelId } from "./reservation-paint";

const DONE: Record<string, { plain: MessageKey; named: MessageKey }> = {
  seated: { plain: "reservation.action.seated", named: "reservation.action.seatedNamed" },
  attended: { plain: "reservation.action.ended", named: "reservation.action.endedNamed" },
  no_show: { plain: "reservation.action.markedNoShow", named: "reservation.action.markedNoShowNamed" },
  booked: { plain: "reservation.action.backToBooked", named: "reservation.action.backToBookedNamed" },
};

/** What the notice says after a status change, with the guest's name when there is one. */
function doneMessage(status: string, name: string | undefined): string {
  const done = DONE[status];
  if (!done) return t("reservation.edit.done");
  return name ? t(done.named, { name }) : t(done.plain);
}

interface SetStatusOptions {
  undoable?: boolean;
  onNeedsTable?: () => void;
  // `onError` hands the failure to a panel that is still open, which shows it next to its buttons instead of in
  // a notice that goes away.
  onError?: (message: string) => void;
}

/** Changes the status of a reservation, with Undo. Resolves to whether it worked. */
export function useSetStatus(
  venueId: string,
  run: (work: () => Promise<unknown>, onError: (err: unknown) => void) => Promise<boolean>,
  paint: (id: string, status: string) => void,
) {
  const setStatus = useCallback(
    async (target: ActionTarget, status: string, opts: SetStatusOptions = {}): Promise<boolean> => {
      const previous = target.status;
      return run(
        async () => {
          // A cancel of this reservation that still waits for Undo goes first: changes reach the server in order.
          await flushDeferredChange(cancelId(target.id));
          paint(target.id, status);
          await api.setStatus(venueId, target.id, status);
          toast.success(doneMessage(status, target.guest?.name), {
            action:
              opts.undoable === false
                ? undefined
                : {
                    label: t("common.undo"),
                    onClick: () => void setStatus({ ...target, status }, previous, { undoable: false }),
                  },
          });
        },
        (err) => {
          const needsTable = isApiError(err, "table_required");
          const message = errorMessage(err, t(needsTable ? "agenda.assignFirst" : "agenda.updateFailed"));
          if (opts.onError) opts.onError(message);
          else toast.error(message);
          if (needsTable) opts.onNeedsTable?.();
        },
      );
    },
    [run, paint, venueId],
  );
  return setStatus;
}
