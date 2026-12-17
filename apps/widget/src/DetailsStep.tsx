import type { FormEvent, ReactNode } from "react";
import type { PublicConfig } from "./api";
import { formatDate } from "./dates";
import type { Translate } from "./messages";
import { NoteField } from "./NoteField";
import { partyLabel } from "./party-label";
import { noticeHref } from "./theme";
import { Field, Section } from "./ui";
import { inputClass, primaryButton, secondaryButton } from "./ui-classes";
import type { Choice } from "./use-booking-choice";
import type { Details } from "./use-details";
import { withoutError } from "./validate";

type Sending = null | { kind: "checking" } | { kind: "sending" };

function NameField({ t, id, details }: { t: Translate; id: string; details: Details }) {
  const { errors } = details;
  return (
    <Field id={id} label={t("field.name")} error={errors.name && t(errors.name)}>
      <input
        ref={details.nameRef}
        id={id}
        type="text"
        autoComplete="name"
        required
        maxLength={100}
        value={details.name}
        onChange={(e) => {
          details.setName(e.target.value);
          details.setErrors((current) => withoutError(current, "name"));
        }}
        aria-invalid={errors.name ? true : undefined}
        aria-describedby={errors.name ? `${id}-error` : undefined}
        className={inputClass}
      />
    </Field>
  );
}

function ContactField({ t, id, details }: { t: Translate; id: string; details: Details }) {
  const { errors } = details;
  return (
    <Field id={id} label={t("field.contact")} hint={t("field.contactHint")} error={errors.contact && t(errors.contact)}>
      <input
        ref={details.contactRef}
        id={id}
        type="text"
        autoComplete="email"
        required
        maxLength={254}
        value={details.contact}
        onChange={(e) => {
          details.setContact(e.target.value);
          details.setErrors((current) => withoutError(current, "contact"));
        }}
        aria-invalid={errors.contact ? true : undefined}
        aria-describedby={`${id}-hint${errors.contact ? ` ${id}-error` : ""}`}
        className={inputClass}
      />
    </Field>
  );
}

/** A field only a bot fills in: out of sight, out of the tab order and hidden from screen readers. */
function Honeypot({ t, id, details }: { t: Translate; id: string; details: Details }) {
  return (
    <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
      <label htmlFor={id}>{t("field.honeypot")}</label>
      <input
        id={id}
        name="oc-extra"
        type="text"
        tabIndex={-1}
        autoComplete="off"
        value={details.honeypot}
        onChange={(e) => details.setHoneypot(e.target.value)}
      />
    </div>
  );
}

function Progress({ t, sending, percent }: { t: Translate; sending: Sending; percent: number }) {
  return (
    <p role="status" aria-live="polite" className="min-h-6 text-muted">
      {sending?.kind === "checking" && t("progress.checking", { percent })}
      {sending?.kind === "sending" && t("progress.sending")}
    </p>
  );
}

function PrivacyLink({ t, href }: { t: Translate; href: string }) {
  return (
    <p>
      <a href={href} target="_blank" rel="noopener noreferrer" className="inline-block min-h-11 py-2 underline [overflow-wrap:anywhere]">
        {t("notice.privacy")}
      </a>
    </p>
  );
}

/** The last step: who is booking, with the request's progress and the way back. */
export function DetailsStep(props: {
  t: Translate;
  locale: string;
  ids: string;
  config: PublicConfig;
  date: string;
  choice: Choice;
  details: Details;
  alert: ReactNode;
  sending: Sending;
  tries: number;
  onBook(event: FormEvent): void;
  onBack(): void;
}) {
  const { t, locale, ids, config, date, choice, details, alert, sending, tries, onBook, onBack } = props;
  const privacyHref = noticeHref(config.privacyNoticeUrl);
  const progress = Math.min(99, Math.floor((tries / 2 ** config.challenge.difficulty) * 100));
  const partySize = choice.party === "more" ? 0 : choice.party;
  const summary = t("summary", { date: formatDate(date, locale), time: choice.time, party: partyLabel(t, partySize) });
  return (
    <Section title={t("step.details")} focus>
      <p className="rounded-oc bg-surface p-3">{summary}</p>
      {alert}
      <form className="space-y-4" onSubmit={onBook} noValidate aria-busy={sending !== null}>
        <NameField t={t} id={`${ids}-name`} details={details} />
        <ContactField t={t} id={`${ids}-contact`} details={details} />
        <NoteField t={t} id={`${ids}-note`} value={details.note} onChange={details.setNote} />
        <Honeypot t={t} id={`${ids}-extra`} details={details} />
        <Progress t={t} sending={sending} percent={progress} />
        <div className="flex gap-3">
          <button type="button" className={secondaryButton} disabled={sending !== null} onClick={onBack}>
            {t("action.back")}
          </button>
          <button type="submit" className={primaryButton} disabled={sending !== null}>
            {t("action.book")}
          </button>
        </div>
        {privacyHref && <PrivacyLink t={t} href={privacyHref} />}
      </form>
    </Section>
  );
}
