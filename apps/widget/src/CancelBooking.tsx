import type { ReactNode } from "react";
import type { PublicReservation } from "./api";
import { formatDate } from "./dates";
import type { Locale, Translate } from "./messages";
import { NoticeBox } from "./NoticeBox";
import { partyLabel } from "./party-label";
import { Section } from "./ui";
import { dangerButton, secondaryButton } from "./ui-classes";
import type { Notice } from "./use-booking-actions";

/** The question before a booking is cancelled. */
export function CancelBooking(props: {
  t: Translate;
  locale: Locale;
  view: PublicReservation;
  notice: Notice | null;
  callVenue: ReactNode;
  busy: boolean;
  onKeep(): void;
  onConfirm(): void;
}) {
  const { t, locale, view, notice, callVenue, busy, onKeep, onConfirm } = props;
  return (
    <Section title={t("manage.cancelTitle")} focus>
      <p>
        {t("manage.whenValue", { date: formatDate(view.date, locale), time: view.time })}, {partyLabel(t, view.partySize)}
      </p>
      <p>{t("manage.cancelBody")}</p>
      <NoticeBox notice={notice} t={t} callVenue={callVenue} />
      <p role="status" aria-live="polite" className="min-h-6 text-muted">
        {busy ? t("manage.cancelling") : ""}
      </p>
      <div className="flex gap-3">
        <button type="button" className={secondaryButton} disabled={busy} onClick={onKeep}>
          {t("manage.cancelKeep")}
        </button>
        <button type="button" className={dangerButton} disabled={busy} onClick={onConfirm}>
          {t("manage.cancelConfirm")}
        </button>
      </div>
    </Section>
  );
}
