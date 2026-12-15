import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { t, type MessageKey } from "@/i18n";
import { api, type FloorTable, type Reservation } from "@/lib/api";
import { errorMessage, isApiError } from "@/lib/error-message";

/** What an action needs to know about the reservation it changes. */
export interface ActionTarget {
  id: string;
  status: string;
  guest?: { name?: string };
  tables?: string[];
}

const DONE: Record<string, { plain: MessageKey; named: MessageKey }> = {
  seated: { plain: "reservation.action.seated", named: "reservation.action.seatedNamed" },
  attended: { plain: "reservation.action.ended", named: "reservation.action.endedNamed" },
  no_show: { plain: "reservation.action.markedNoShow", named: "reservation.action.markedNoShowNamed" },
  booked: { plain: "reservation.action.backToBooked", named: "reservation.action.backToBookedNamed" },
};

/** Every list that shows a reservation, a table or a free slot of this venue. */
export function useInvalidateReservations(venueId: string) {
  const queryClient = useQueryClient();
  return useCallback(() => {
    for (const key of ["agenda", "floor", "availability", "table-availability", "preshift", "reservation", "pacing", "waitlist"]) {
      void queryClient.invalidateQueries({ queryKey: [key, venueId] });
    }
  }, [queryClient, venueId]);
}

/**
 * The changes staff make to a reservation during service, the same from the agenda, the floor plan and the
 * reservation panel. Each one says what happened and offers Undo, because a wrong tap mid-service is normal.
 * Cancelling is the one change the engine cannot take back, so it has no Undo and the caller asks first.
 */
export function useReservationActions(venueId: string) {
  const invalidate = useInvalidateReservations(venueId);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(0);

  // The screen answers the tap at once: the lists and the plan show the new status before the server confirms it.
  // Every action refetches when it settles, so a refused change goes back to what the server holds.
  const paint = useCallback(
    (id: string, status: string) => {
      queryClient.setQueriesData<{ reservations: Reservation[] }>({ queryKey: ["agenda", venueId] }, (data) =>
        data?.reservations ? { ...data, reservations: data.reservations.map((r) => (r.id === id ? { ...r, status } : r)) } : data,
      );
      queryClient.setQueriesData<Reservation>({ queryKey: ["reservation", venueId, id] }, (r) => (r ? { ...r, status } : r));
      queryClient.setQueriesData<{ tables: FloorTable[]; live?: boolean }>({ queryKey: ["floor", venueId] }, (data) =>
        data?.tables
          ? {
              ...data,
              tables: data.tables.map((table): FloorTable => {
                if (table.reservationId !== id) return table;
                if (status === "seated") return { ...table, state: "seated" };
                if (status === "booked") return { ...table, state: "reserved", overdue: undefined };
                const { reservationId: _r, guestName: _g, partySize: _p, time: _t, until: _u, overdue: _o, ...rest } = table;
                return { ...rest, occupied: false, state: "free" };
              }),
            }
          : data,
      );
    },
    [queryClient, venueId],
  );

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

  const setStatus = useCallback(
    async (
      target: ActionTarget,
      status: string,
      opts: { undoable?: boolean; onNeedsTable?: () => void } = {},
    ): Promise<boolean> => {
      const previous = target.status;
      return run(
        async () => {
          paint(target.id, status);
          await api.setStatus(venueId, target.id, status);
          const name = target.guest?.name;
          const done = DONE[status];
          const message = !done ? t("reservation.edit.done") : name ? t(done.named, { name }) : t(done.plain);
          toast.success(message, {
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
          if (isApiError(err, "table_required")) {
            toast.error(errorMessage(err, t("agenda.assignFirst")));
            opts.onNeedsTable?.();
            return;
          }
          toast.error(errorMessage(err, t("agenda.updateFailed")));
        },
      );
    },
    [run, paint, venueId],
  );

  const setTables = useCallback(
    async (target: ActionTarget, tables: string[], opts: { undoable?: boolean; quiet?: boolean } = {}): Promise<boolean> => {
      const previous = target.tables ?? [];
      return run(
        async () => {
          await api.modifyReservation(venueId, target.id, { tables });
          if (opts.quiet) return;
          toast.success(t(previous.length > 0 ? "floor.moved" : "reservation.assign.done"), {
            action:
              opts.undoable === false || previous.length === 0
                ? undefined
                : {
                    label: t("common.undo"),
                    onClick: () => void setTables({ ...target, tables }, previous, { undoable: false }),
                  },
          });
        },
        (err) => toast.error(errorMessage(err, t(previous.length > 0 ? "floor.moveFailed" : "reservation.assign.failed"))),
      );
    },
    [run, venueId],
  );

  const cancel = useCallback(
    (target: ActionTarget): Promise<boolean> =>
      run(
        async () => {
          paint(target.id, "cancelled");
          await api.cancelReservation(venueId, target.id);
          toast.success(t("agenda.cancelled"));
        },
        (err) => toast.error(errorMessage(err, t("agenda.cancelFailed"))),
      ),
    [run, paint, venueId],
  );

  return { setStatus, setTables, cancel, invalidate, pending: busy > 0 };
}
