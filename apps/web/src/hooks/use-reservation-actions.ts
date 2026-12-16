import { useCallback, useState } from "react";
import { useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { t, type MessageKey } from "@/i18n";
import { api, type FloorTable, type Reservation } from "@/lib/api";
import { defer, flushDeferredChange, pendingTargets } from "@/lib/deferred";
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

/** The kind of a cancel that waits for Undo (`lib/deferred.ts`). Its targets are reservation ids. */
export const CANCEL_KIND = "reservation-cancel";

const cancelId = (reservationId: string) => `reservation:${reservationId}`;

type AgendaData = { reservations: Reservation[] };
type FloorData = { tables: FloorTable[]; live?: boolean };

function paintAgenda(data: AgendaData | undefined, id: string, status: string): AgendaData | undefined {
  if (!data?.reservations?.some((r) => r.id === id && r.status !== status)) return data;
  return { ...data, reservations: data.reservations.map((r) => (r.id === id ? { ...r, status } : r)) };
}

function paintReservation(r: Reservation | undefined, id: string, status: string): Reservation | undefined {
  return r && r.id === id && r.status !== status ? { ...r, status } : r;
}

function paintFloor(data: FloorData | undefined, id: string, status: string): FloorData | undefined {
  if (!data?.tables?.some((table) => table.reservationId === id)) return data;
  return {
    ...data,
    tables: data.tables.map((table): FloorTable => {
      if (table.reservationId !== id) return table;
      if (status === "seated") return { ...table, state: "seated" };
      if (status === "booked") return { ...table, state: "reserved", overdue: undefined };
      const { reservationId: _r, guestName: _g, partySize: _p, time: _t, until: _u, overdue: _o, ...rest } = table;
      return { ...rest, occupied: false, state: "free" };
    }),
  };
}

/** The same change on whatever one query holds: a day of the agenda, one reservation or the floor. */
function paintQuery(key: QueryKey, data: unknown, id: string, status: string): unknown {
  if (key[0] === "agenda") return paintAgenda(data as AgendaData | undefined, id, status);
  if (key[0] === "reservation") return paintReservation(data as Reservation | undefined, id, status);
  if (key[0] === "floor") return paintFloor(data as FloorData | undefined, id, status);
  return data;
}

const PAINTED = ["agenda", "reservation", "floor"];
const overlaid = new WeakSet<QueryClient>();

/**
 * A cancel that waits for Undo has not reached the server, so every refetch in that window (the live floor asks
 * every 20 seconds, and any other change refreshes the lists) would bring the reservation back as booked. While a
 * cancel waits, fresh data is painted cancelled again as it arrives.
 */
function overlayWaitingCancels(queryClient: QueryClient) {
  if (overlaid.has(queryClient)) return;
  overlaid.add(queryClient);
  queryClient.getQueryCache().subscribe((event) => {
    // `manual` marks our own setQueryData: painting must not answer itself.
    if (event.type !== "updated" || event.action.type !== "success" || event.action.manual) return;
    const key = event.query.queryKey;
    if (!PAINTED.includes(key[0] as string)) return;
    const ids = pendingTargets(CANCEL_KIND);
    if (ids.length === 0) return;
    const fresh = event.query.state.data;
    const painted = ids.reduce((data, id) => paintQuery(key, data, id, "cancelled"), fresh);
    if (painted !== fresh) queryClient.setQueryData(key, painted);
  });
}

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
 * Cancelling is the one change the engine cannot take back, so it is not sent at once: the screen shows it
 * cancelled, the toast offers Undo, and the request leaves when that window closes (`lib/deferred.ts`).
 */
export function useReservationActions(venueId: string) {
  const invalidate = useInvalidateReservations(venueId);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(0);

  // The screen answers the tap at once: the lists and the plan show the new status before the server confirms it.
  // Every action refetches when it settles, so a refused change goes back to what the server holds.
  const paint = useCallback(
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
      // `onError` hands the failure to a panel that is still open, which shows it next to its buttons instead of in
      // a notice that goes away.
      opts: { undoable?: boolean; onNeedsTable?: () => void; onError?: (message: string) => void } = {},
    ): Promise<boolean> => {
      const previous = target.status;
      return run(
        async () => {
          // A cancel of this reservation that still waits for Undo goes first: changes reach the server in order.
          await flushDeferredChange(cancelId(target.id));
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

  const setTables = useCallback(
    async (
      target: ActionTarget,
      tables: string[],
      // `onError`: as for `setStatus`.
      opts: { undoable?: boolean; quiet?: boolean; onError?: (message: string) => void } = {},
    ): Promise<boolean> => {
      const previous = target.tables ?? [];
      // A seated party must hold a table, so a first table given to one cannot be taken away again.
      const reversible = previous.length > 0 || target.status !== "seated";
      return run(
        async () => {
          await flushDeferredChange(cancelId(target.id));
          await api.modifyReservation(venueId, target.id, { tables });
          if (opts.quiet) return;
          const done = tables.length === 0 ? "undo.tablesCleared" : previous.length > 0 ? "floor.moved" : "reservation.assign.done";
          toast.success(t(done), {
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

  const cancel = useCallback(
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

  /**
   * Say that a reservation or a walk-in was made, with Undo. Undoing a booking cancels it: a guest who was sent a
   * confirmation is sent the cancellation too, which is what should happen to a booking made by mistake.
   */
  const announceCreated = useCallback(
    (reservation: Pick<Reservation, "id">, message: string) => {
      toast.success(message, {
        action: {
          label: t("common.undo"),
          onClick: () =>
            void run(
              async () => {
                await api.cancelReservation(venueId, reservation.id);
                toast.success(t("undo.createdUndone"));
              },
              (err) => toast.error(errorMessage(err, t("undo.failed"))),
            ),
        },
      });
    },
    [run, venueId],
  );

  /**
   * Say that a reservation was edited, with Undo. `before` is the reservation as it was when the form opened: its
   * date, time, party, tables, name, consent, rating and note are written back together, because the engine may
   * have moved the tables for the new time or size.
   */
  const announceEdited = useCallback(
    (before: Reservation, message: string) => {
      toast.success(message, {
        action: {
          label: t("common.undo"),
          onClick: () =>
            void run(
              async () => {
                await api.modifyReservation(venueId, before.id, {
                  date: before.date,
                  time: before.time,
                  partySize: before.partySize,
                  ...(before.tables?.length ? { tables: before.tables } : {}),
                  guest: { name: before.guest.name ?? "", ...(before.guest.consent ? { consent: before.guest.consent } : {}) },
                  rating: before.rating ?? null,
                  commentary: before.commentary ?? "",
                });
                toast.success(t("undo.editUndone"));
              },
              (err) => toast.error(errorMessage(err, t("undo.failed"))),
            ),
        },
      });
    },
    [run, venueId],
  );

  return { setStatus, setTables, cancel, announceCreated, announceEdited, invalidate, pending: busy > 0 };
}
