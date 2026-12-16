import type { ReactNode } from "react";
import type { PublicReservation } from "./api";
import { formatDate, formatInstant, formatSpan } from "./dates";
import type { Locale, MessageId, Translate } from "./messages";
import { NoticeBox } from "./NoticeBox";
import { partyLabel } from "./party-label";
import { Section } from "./ui";
import { primaryButton, secondaryButton } from "./ui-classes";
import type { Mode, Notice } from "./use-booking-actions";

const STATUS_LABELS: Record<string, MessageId> = {
  booked: "manage.status.booked",
  seated: "manage.status.seated",
  attended: "manage.status.attended",
  no_show: "manage.status.no_show",
  cancelled: "manage.status.cancelled",
};

const statusLabel = (t: Translate, status: string) => (STATUS_LABELS[status] ? t(STATUS_LABELS[status]) : status);

function detailRows(t: Translate, locale: Locale, view: PublicReservation): [MessageId, string][] {
  return [
    ["manage.venue", view.venue.name],
    ["manage.when", t("manage.whenValue", { date: formatDate(view.date, locale), time: view.time })],
    ["field.party", partyLabel(t, view.partySize)],
    ["manage.name", view.guest.name],
    ["manage.contact", view.guest.contact],
    ["manage.note", view.commentary || t("manage.noNote")],
    ["manage.status", statusLabel(t, view.status)],
  ];
}

function ChangeButtons({ t, onGo }: { t: Translate; onGo(mode: Mode): void }) {
  return (
    <div className="flex flex-col gap-3">
      <button type="button" className={primaryButton} onClick={() => onGo("edit")}>
        {t("manage.edit")}
      </button>
      <button type="button" className={`${secondaryButton} w-full`} onClick={() => onGo("cancel")}>
        {t("manage.cancel")}
      </button>
    </div>
  );
}

/** The booking's details, with the way to change or cancel it while that is still allowed. */
export function BookingDetails(props: {
  t: Translate;
  locale: Locale;
  view: PublicReservation;
  notice: Notice | null;
  callVenue: ReactNode;
  closed: boolean;
  focus: boolean;
  onGo(mode: Mode): void;
}) {
  const { t, locale, view, notice, callVenue, closed, focus, onGo } = props;
  return (
    <Section title={view.status === "cancelled" ? t("manage.cancelledTitle") : t("manage.title")} focus={focus}>
      <NoticeBox notice={notice} t={t} callVenue={callVenue} />
      <dl className="divide-y divide-border rounded-oc border border-border bg-surface">
        {detailRows(t, locale, view).map(([label, value]) => (
          <div key={label} className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2 p-3">
            <dt className="text-muted">{t(label)}</dt>
            <dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      {closed ? (
        <div role="status" className="space-y-2">
          <p>
            {t("manage.closed")}
            {view.status === "booked" && ` ${t("manage.closedRule", { before: formatSpan(view.cutoffMinutes, locale) })}`}
          </p>
          <p>{callVenue}</p>
        </div>
      ) : (
        <>
          <p className="text-muted">
            {t("manage.changeableUntil", { when: formatInstant(view.changeableUntil, locale) })}
          </p>
          <p className="text-sm text-muted">{t("manage.moveHint")}</p>
          <ChangeButtons t={t} onGo={onGo} />
        </>
      )}
    </Section>
  );
}
