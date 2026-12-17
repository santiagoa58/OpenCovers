import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useT } from "@/i18n";
import { api, COMMENTARY_MAX, type Reservation } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { formatReservationCommentary } from "@/lib/reservation-commentary";
import { NO_RATING, refreshAfterEdit, toValues, type EditValues } from "./edit-reservation-values";
import { useEditTables } from "./use-edit-tables";

/** The form of an edit, filled from the reservation each time one opens, and what saving it does. */
export function useEditReservation(venueId: string, reservation: Reservation | null, onDone: () => void) {
  const t = useT();
  const queryClient = useQueryClient();
  const { announceEdited } = useReservationActions(venueId);
  const bookingDetails = formatReservationCommentary(reservation?.commentary, "");
  const form = useForm<EditValues>({ defaultValues: toValues(reservation) });
  const { reset, setError, watch } = form;
  const tables = useEditTables(venueId, reservation, { date: watch("date"), time: watch("time"), partySize: watch("partySize") });

  useEffect(() => {
    reset(toValues(reservation));
  }, [reservation, reset]);

  async function save(values: EditValues) {
    if (!reservation) return;
    if (tables.needed && tables.selected.length === 0) {
      setError("root", { message: t("reservation.edit.noTable") }); // i18n-ok: "root" is the form's own name for its error
      return;
    }
    try {
      await api.modifyReservation(venueId, reservation.id, {
        date: values.date,
        time: values.time,
        partySize: values.partySize,
        // The tables it holds will not do then: the free ones picked here go with the move.
        ...(tables.needed && tables.selected.length > 0 ? { tables: tables.selected } : {}),
        guest: { name: values.name.trim(), consent: values.consent },
        rating: values.rating === NO_RATING ? null : Number(values.rating),
        commentary: formatReservationCommentary(reservation.commentary, values.commentary),
      });
      await refreshAfterEdit(queryClient, venueId, reservation.id);
      announceEdited(reservation, t("reservation.edit.done"));
      onDone();
    } catch (err) {
      // Another party may have taken a table meanwhile: what is free is asked again, and the table above follows.
      void queryClient.invalidateQueries({ queryKey: ["table-availability", venueId] });
      // The dialog stays open, so the reason stays in it, next to Save, until the next try.
      setError("root", { message: errorMessage(err, t("reservation.edit.failed")) }); // i18n-ok
    }
  }

  return {
    form,
    tables,
    submit: form.handleSubmit(save),
    staffNoteMax: Math.max(0, COMMENTARY_MAX - (bookingDetails ? bookingDetails.length + "\nStaff note: ".length : 0)),
  };
}
