import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useT } from "@/i18n";
import { api, COMMENTARY_MAX, type Reservation } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { formatReservationCommentary } from "@/lib/reservation-commentary";
import { NO_RATING, refreshAfterEdit, toValues, type EditValues } from "./edit-reservation-values";

/** The form of an edit, filled from the reservation each time one opens, and what saving it does. */
export function useEditReservation(venueId: string, reservation: Reservation | null, onDone: () => void) {
  const t = useT();
  const queryClient = useQueryClient();
  const { announceEdited } = useReservationActions(venueId);
  const bookingDetails = formatReservationCommentary(reservation?.commentary, "");
  const form = useForm<EditValues>({ defaultValues: toValues(reservation) });
  const { reset, setError } = form;

  useEffect(() => {
    reset(toValues(reservation));
  }, [reservation, reset]);

  async function save(values: EditValues) {
    if (!reservation) return;
    try {
      await api.modifyReservation(venueId, reservation.id, {
        date: values.date,
        time: values.time,
        partySize: values.partySize,
        guest: { name: values.name.trim(), consent: values.consent },
        rating: values.rating === NO_RATING ? null : Number(values.rating),
        commentary: formatReservationCommentary(reservation.commentary, values.commentary),
      });
      await refreshAfterEdit(queryClient, venueId, reservation.id);
      announceEdited(reservation, t("reservation.edit.done"));
      onDone();
    } catch (err) {
      // The dialog stays open, so the reason stays in it, next to Save, until the next try.
      setError("root", { message: errorMessage(err, t("reservation.edit.failed")) }); // i18n-ok
    }
  }

  return {
    form,
    submit: form.handleSubmit(save),
    staffNoteMax: Math.max(0, COMMENTARY_MAX - (bookingDetails ? bookingDetails.length + "\nStaff note: ".length : 0)),
  };
}
