import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useT } from "@/i18n";
import { api } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";
import { type FormValues, submitFailure } from "./new-reservation-model";
import type { BookingDraft } from "./use-booking-draft";
import type { BookingAvailability } from "./use-booking-availability";

/** Sends the booking, and has every screen that shows bookings or free tables ask again. */
async function createBooking(queryClient: QueryClient, venueId: string, draft: BookingDraft, values: FormValues, tables: string[] | undefined) {
  const created = await api.createReservation(venueId, {
    date: draft.date,
    time: draft.time,
    partySize: draft.partySize,
    tables,
    guest: { name: values.name || undefined, contact: values.contact || undefined },
    commentary: values.commentary.trim() || undefined,
  });
  // TODO(floor): Pacing, preshift, layouts and the calendar days are not read again, so the busy-times strip and the
  // pre-shift list stay without the new booking for up to 30 seconds. Use the same keys as useRunAction.
  for (const key of ["agenda", "availability", "table-availability", "floor"]) {
    await queryClient.invalidateQueries({ queryKey: [key, venueId] });
  }
  return created;
}

/**
 * Sends the booking with these tables, or none for the engine to choose; when it is refused, the form says why and
 * what can be done about it.
 */
export function useSendBooking({
  venueId,
  draft,
  facts,
  onOpenChange,
}: {
  venueId: string;
  draft: BookingDraft;
  facts: BookingAvailability;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const queryClient = useQueryClient();
  const { announceCreated } = useReservationActions(venueId);
  return async (values: FormValues, tables: string[] | undefined) => {
    try {
      const created = await createBooking(queryClient, venueId, draft, values, tables);
      const at = (created?.tables ?? []).map((id) => facts.tables.find((table) => table.id === id)?.name ?? id).join(" + ");
      announceCreated(created, at ? t("reservation.new.doneAt", { tables: at }) : t("reservation.new.done"));
      onOpenChange(false);
    } catch (err) {
      const context = {
        choosing: tables !== undefined,
        duration: facts.duration,
        time: displayTime(draft.time),
        partySize: draft.partySize,
        tables: facts.tables,
        noTableFits: facts.noTableFits,
      };
      const failure = submitFailure(err, context);
      draft.setRefusal(failure.refusal);
      if (failure.refetch) void facts.tableAvailability.refetch();
    }
  };
}
