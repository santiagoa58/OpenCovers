import { useCallback } from "react";
import { toast } from "@/lib/toast";
import { t, type MessageKey } from "@/i18n";
import { api } from "@/lib/api";
import { flushDeferredChange } from "@/lib/deferred";
import { errorMessage } from "@/lib/error-message";
import type { ActionTarget } from "./reservation-action-target";
import { cancelId } from "./reservation-paint";

/** What the notice says after the tables of a reservation changed: cleared, moved from others, or first given. */
function doneMessageKey(tables: string[], previous: string[]): MessageKey {
  if (tables.length === 0) return "undo.tablesCleared";
  return previous.length > 0 ? "floor.moved" : "reservation.assign.done";
}

interface SetTablesOptions {
  undoable?: boolean;
  quiet?: boolean;
  // `onError`: as for `setStatus`.
  onError?: (message: string) => void;
}

/** Gives a reservation other tables, with Undo. Resolves to whether it worked. */
export function useSetTables(
  venueId: string,
  run: (work: () => Promise<unknown>, onError: (err: unknown) => void) => Promise<boolean>,
) {
  const setTables = useCallback(
    async (target: ActionTarget, tables: string[], opts: SetTablesOptions = {}): Promise<boolean> => {
      const previous = target.tables ?? [];
      // A seated party must hold a table, so a first table given to one cannot be taken away again.
      const reversible = previous.length > 0 || target.status !== "seated";
      return run(
        async () => {
          await flushDeferredChange(cancelId(target.id));
          await api.modifyReservation(venueId, target.id, { tables });
          if (opts.quiet) return;
          toast.success(t(doneMessageKey(tables, previous)), {
            action:
              opts.undoable === false || !reversible
                ? undefined
                : {
                    label: t("common.undo"),
                    onClick: () => void setTables({ ...target, tables }, previous, { undoable: false }),
                  },
          });
        },
        (err) => {
          const message = errorMessage(err, t(previous.length > 0 ? "floor.moveFailed" : "reservation.assign.failed"));
          if (opts.onError) opts.onError(message);
          else toast.error(message);
        },
      );
    },
    [run, venueId],
  );
  return setTables;
}
