import { type RefObject, useRef } from "react";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useNoOpeningHours } from "@/components/no-opening-hours";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useT } from "@/i18n";
import { api } from "@/lib/api";
import { trimTables } from "@/lib/table-choices";
import { useTimeDisplay } from "@/lib/time-format";
import { type BookingCheck, type FormValues, missingRefusal, submitFailure } from "./new-reservation-model";
import { partySizeError, type RefusalFix } from "./refusal";
import { type BookingDraft, useBookingDraft, useSnapToGrid } from "./use-booking-draft";
import { type BookingAvailability, useBookingAvailability } from "./use-booking-availability";

export type NewReservationOptions = {
  venueId: string;
  date: string;
  time: string;
  partySize: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTableIds: string[];
};

/** Take the person to what fixes the refusal: the field to change gets the focus, so it is in view and in hand. */
function useRefusalFix(formRef: RefObject<HTMLFormElement | null>, draft: BookingDraft) {
  // The first of these that is on the page: a field that is open comes before the control that would open it.
  const reach = (...selectors: string[]) => {
    const target = selectors.map((selector) => formRef.current?.querySelector<HTMLElement>(selector)).find(Boolean);
    target?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    target?.focus({ preventScroll: true });
  };
  return (way: RefusalFix) => {
    if (way === "auto" || way === "pickTables") {
      draft.setRefusal(null);
      draft.setChoosing(way === "pickTables");
      // After the picker is on the page.
      setTimeout(() => reach("[data-fix=table]"), 0);
      return;
    }
    if (way === "table") reach("[data-fix=table] button[aria-pressed=false]:enabled", "[data-fix=table]");
    if (way === "time") reach("#reservation-time");
    if (way === "date") reach("#reservation-date");
    if (way === "party") reach("[data-fix=party] input", "[data-fix=party] [role=radio][aria-checked=true]", "[data-fix=party] [role=radio]");
  };
}

/** What the booking is checked against before it is sent. */
function checkOf(draft: BookingDraft, facts: BookingAvailability, displayTime: (time: string) => string): BookingCheck {
  const nameOf = (ids: string[]) => ids.map((id) => facts.tables.find((table) => table.id === id)?.name ?? id).join(" + ");
  return {
    ...facts,
    partyError: partySizeError(draft.partySize),
    partySize: draft.partySize,
    choosing: draft.choosing,
    selected: draft.selected,
    unchecked: facts.tableAvailability.isPending || facts.tableAvailability.isError,
    nameOf,
    displayTime,
  };
}

/** Sends the booking, and has every screen that shows bookings or free tables ask again. */
async function createBooking(queryClient: QueryClient, venueId: string, draft: BookingDraft, values: FormValues) {
  const created = await api.createReservation(venueId, {
    date: draft.date,
    time: draft.time,
    partySize: draft.partySize,
    tables: draft.choosing ? draft.selected : undefined,
    guest: { name: values.name || undefined, contact: values.contact || undefined },
    commentary: values.commentary.trim() || undefined,
  });
  for (const key of ["agenda", "availability", "table-availability", "floor"]) {
    await queryClient.invalidateQueries({ queryKey: [key, venueId] });
  }
  return created;
}

/** Everything the booking form does: the draft, what the venue says about it, checking it and sending it. */
export function useNewReservation({ venueId, date: initialDate, time: initialTime, partySize: initialPartySize, open, onOpenChange, initialTableIds }: NewReservationOptions) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const queryClient = useQueryClient();
  const { announceCreated } = useReservationActions(venueId);
  const formRef = useRef<HTMLFormElement>(null);
  const draft = useBookingDraft(open, { date: initialDate, time: initialTime, partySize: initialPartySize, tableIds: initialTableIds });
  const { date, time, partySize, choosing, selected } = draft;
  const facts = useBookingAvailability({ venueId, open, date, time, partySize, selected, choosing });
  useSnapToGrid(open, facts.slots, draft);
  const fix = useRefusalFix(formRef, draft);

  async function submit(values: FormValues) {
    draft.setRefusal(null);
    draft.setTried(true);
    const stopped = missingRefusal(checkOf(draft, facts, displayTime));
    if (stopped) {
      draft.setRefusal(stopped);
      return;
    }
    try {
      const created = await createBooking(queryClient, venueId, draft, values);
      const at = (created?.tables ?? []).map((id) => facts.tables.find((table) => table.id === id)?.name ?? id).join(" + ");
      announceCreated(created, at ? t("reservation.new.doneAt", { tables: at }) : t("reservation.new.done"));
      onOpenChange(false);
    } catch (err) {
      const failure = submitFailure(err, { choosing, duration: facts.duration, time: displayTime(time), partySize });
      draft.setRefusal(failure.refusal);
      if (failure.refetch) void facts.tableAvailability.refetch();
    }
  }

  return {
    draft,
    facts,
    formRef,
    fix,
    submit: draft.form.handleSubmit(submit),
    noHours: useNoOpeningHours(open ? venueId : null),
    partyError: partySizeError(partySize),
    guests: facts.validParty ? t("common.guests", { count: partySize }) : "",
    changeParty: (next: number) => {
      draft.setRefusal(null);
      draft.setPartySize(next);
      // A smaller party lets go of the tables it no longer needs; the first ones chosen stay.
      draft.setSelected((chosen) => trimTables(facts.choices, chosen, next));
    },
  };
}

export type NewReservation = ReturnType<typeof useNewReservation>;
