import type { PublicConfig } from "./api";
import { formatDate } from "./dates";
import type { Translate } from "./messages";
import { partyLabel } from "./party-label";
import { Section } from "./ui";
import { primaryButton, secondaryButton } from "./ui-classes";
import type { Choice } from "./use-booking-choice";

function EditButton({ t, field, onClick }: { t: Translate; field: string; onClick(): void }) {
  return (
    <button
      type="button"
      className="min-h-11 shrink-0 px-2 underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      aria-label={t("summary.edit", { field })}
      onClick={onClick}
    >
      {t("action.edit")}
    </button>
  );
}

function summaryRows(t: Translate, locale: string, date: string, choice: Choice) {
  const partySize = choice.party === "more" ? 0 : choice.party;
  return [
    { label: t("field.date"), value: formatDate(date, locale) },
    { label: t("field.time"), value: choice.time },
    { label: t("field.party"), value: partyLabel(t, partySize) },
    ...(choice.zone ? [{ label: t("zone.label"), value: choice.zone }] : []),
  ];
}

/** The second step: what the guest picked, each with a way back to change it. */
export function SummaryStep(props: {
  t: Translate;
  locale: string;
  config: PublicConfig;
  date: string;
  choice: Choice;
  onEdit(): void;
  onContinue(): void;
}) {
  const { t, locale, config, date, choice, onEdit, onContinue } = props;
  return (
    <Section title={t("step.summary")} focus>
      <ul className="divide-y divide-border rounded-oc border border-border bg-surface">
        {summaryRows(t, locale, date, choice).map((row) => (
          <li key={row.label} className="flex items-center justify-between gap-3 px-3 py-1">
            <p className="min-w-0">
              <span className="block text-sm text-muted">{row.label}</span>
              <span className="block font-medium [overflow-wrap:anywhere]">{row.value}</span>
            </p>
            <EditButton t={t} field={row.label} onClick={onEdit} />
          </li>
        ))}
        {config.venue.address && (
          <li className="px-3 py-2">
            <span className="block text-sm text-muted">{t("summary.address")}</span>
            <span className="block font-medium [overflow-wrap:anywhere]">{config.venue.address}</span>
          </li>
        )}
      </ul>
      <div className="flex gap-3">
        <button type="button" className={secondaryButton} onClick={onEdit}>
          {t("action.back")}
        </button>
        <button type="button" className={primaryButton} onClick={onContinue}>
          {t("action.continue")}
        </button>
      </div>
    </Section>
  );
}
