import { useCallback } from "react";
import { toast } from "@/lib/toast";
import { t } from "@/i18n";
import { api, type Reservation } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";

/** The notices that say a reservation was made or edited, each with Undo. */
export function useAnnounceChanges(
  venueId: string,
  run: (work: () => Promise<unknown>, onError: (err: unknown) => void) => Promise<boolean>,
) {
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

  return { announceCreated, announceEdited };
}
