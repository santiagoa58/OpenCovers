import type { FormEvent, ReactNode } from "react";
import type { PublicReservation } from "./api";
import type { Translate } from "./messages";
import { NoteField } from "./NoteField";
import { NoticeBox } from "./NoticeBox";
import { Section } from "./ui";
import { inputClass, primaryButton, secondaryButton } from "./ui-classes";
import type { BookingForm, Notice } from "./use-booking-actions";

/** The party size with a minus and a plus button, never below one and never above the most the venue takes. */
function PartyStepper(props: { t: Translate; id: string; form: BookingForm; max: number; busy: boolean }) {
  const { t, id, form, max, busy } = props;
  const { party, setParty } = form;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-medium">
        {t("field.party")}
      </label>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={secondaryButton}
          aria-label={t("manage.partyLess")}
          aria-controls={id}
          disabled={busy || party <= 1}
          onClick={() => setParty((n) => Math.max(1, n - 1))}
        >
          −
        </button>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          max={max}
          value={party}
          onChange={(e) => {
            const n = Number.parseInt(e.target.value, 10);
            if (Number.isInteger(n)) setParty(Math.min(max, Math.max(1, n)));
          }}
          className={`${inputClass} w-20 text-center`}
        />
        <button
          type="button"
          className={secondaryButton}
          aria-label={t("manage.partyMore")}
          aria-controls={id}
          disabled={busy || party >= max}
          onClick={() => setParty((n) => Math.min(max, n + 1))}
        >
          +
        </button>
      </div>
    </div>
  );
}

/** The form to change the party size and the note. */
export function EditBooking(props: {
  t: Translate;
  ids: string;
  view: PublicReservation;
  form: BookingForm;
  notice: Notice | null;
  callVenue: ReactNode;
  busy: boolean;
  onSave(event: FormEvent): void;
  onBack(): void;
}) {
  const { t, ids, view, form, notice, callVenue, busy, onSave, onBack } = props;
  return (
    <Section title={t("manage.editTitle")} focus>
      <NoticeBox notice={notice} t={t} callVenue={callVenue} />
      <form className="space-y-4" onSubmit={onSave} noValidate aria-busy={busy}>
        <PartyStepper
          t={t}
          id={`${ids}-party`}
          form={form}
          max={Math.max(view.maxPartySize, view.partySize)}
          busy={busy}
        />
        <NoteField t={t} id={`${ids}-note`} value={form.note} onChange={form.setNote} />
        <p className="text-sm text-muted">{t("manage.moveHint")}</p>
        <p role="status" aria-live="polite" className="min-h-6 text-muted">
          {busy ? t("manage.saving") : ""}
        </p>
        <div className="flex gap-3">
          <button type="button" className={secondaryButton} disabled={busy} onClick={onBack}>
            {t("action.back")}
          </button>
          <button type="submit" className={primaryButton} disabled={busy}>
            {t("manage.save")}
          </button>
        </div>
      </form>
    </Section>
  );
}
