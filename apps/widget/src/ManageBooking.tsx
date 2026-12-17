import { useId } from "react";
import type { PublicReservation, SelfServiceApi } from "./api";
import { BookingDetails } from "./BookingDetails";
import { CancelBooking } from "./CancelBooking";
import { ContactVenue } from "./ContactVenue";
import { EditBooking } from "./EditBooking";
import type { Locale, Translate } from "./messages";
import { useBookingActions, useBookingForm, useMode } from "./use-booking-actions";

/** The booking a guest can read, change or cancel: one of three screens, with the state they share kept here. */
export function OpenBooking(props: {
  api: SelfServiceApi;
  t: Translate;
  locale: Locale;
  view: PublicReservation;
  closed: boolean;
  newKey(): string;
  onView(view: PublicReservation, closedByEngine?: boolean): void;
  onInvalid(): void;
  onCancelled(view: PublicReservation): void;
}) {
  const { api, t, locale, view, closed, newKey, onView, onInvalid, onCancelled } = props;
  const ids = useId();
  const { mode, moved, setMode } = useMode();
  const form = useBookingForm(view);
  const actions = useBookingActions({ api, view, form, newKey, setMode, onView, onInvalid, onCancelled });
  const callVenue = <ContactVenue t={t} venue={view.venue} />;
  const shared = { t, view, notice: actions.notice, callVenue, busy: actions.busy };

  if (mode === "edit") {
    return (
      <EditBooking
        {...shared}
        ids={ids}
        form={form}
        onSave={actions.save}
        onBack={() => {
          actions.setNotice(null);
          form.setParty(view.partySize);
          form.setNote(view.commentary);
          setMode("view");
        }}
      />
    );
  }
  if (mode === "cancel") {
    return (
      <CancelBooking
        {...shared}
        locale={locale}
        onKeep={() => {
          actions.setNotice(null);
          setMode("view");
        }}
        onConfirm={() => void actions.confirmCancel()}
      />
    );
  }
  return (
    <BookingDetails
      {...shared}
      locale={locale}
      closed={closed}
      focus={moved}
      onGo={(next) => {
        actions.setNotice(null);
        setMode(next);
      }}
    />
  );
}
