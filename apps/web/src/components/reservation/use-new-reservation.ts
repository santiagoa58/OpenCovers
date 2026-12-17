import { type RefObject, useRef } from "react";
import { useNoOpeningHours } from "@/hooks/use-no-opening-hours";
import { useT } from "@/i18n";
import { trimTables } from "@/lib/table-choices";
import { useTimeDisplay } from "@/lib/time-format";
import { type BookingCheck, type FormValues, missingRefusal } from "./new-reservation-model";
import { partySizeError, type RefusalFix } from "./refusal";
import { useSendBooking } from "./use-send-booking";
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

/** Everything the booking form does: the draft, what the venue says about it, checking it and sending it. */
export function useNewReservation({ venueId, date: initialDate, time: initialTime, partySize: initialPartySize, open, onOpenChange, initialTableIds }: NewReservationOptions) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const formRef = useRef<HTMLFormElement>(null);
  const draft = useBookingDraft(open, { date: initialDate, time: initialTime, partySize: initialPartySize, tableIds: initialTableIds });
  const { date, time, partySize, choosing, selected } = draft;
  const facts = useBookingAvailability({ venueId, open, date, time, partySize, selected, choosing });
  useSnapToGrid(open, facts.slots, draft);
  const fix = useRefusalFix(formRef, draft);

  const send = useSendBooking({ venueId, draft, facts, onOpenChange });

  async function submit(values: FormValues) {
    draft.setRefusal(null);
    draft.setTried(true);
    const stopped = missingRefusal(checkOf(draft, facts, displayTime));
    if (stopped) {
      draft.setRefusal(stopped);
      return;
    }
    await send(values, choosing ? selected : undefined);
  }

  /** The person chose to join the tables the engine named: book exactly those, and show them as picked if it fails. */
  function join(tableIds: string[]) {
    draft.setRefusal(null);
    draft.setSelected(tableIds);
    draft.setChoosing(true);
    return draft.form.handleSubmit((values) => send(values, tableIds))();
  }

  return {
    draft,
    facts,
    formRef,
    fix: (way: RefusalFix) => (way === "join" && draft.refusal?.join ? void join(draft.refusal.join.tableIds) : fix(way)),
    submit: draft.form.handleSubmit(submit),
    noHours: useNoOpeningHours(venueId),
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
