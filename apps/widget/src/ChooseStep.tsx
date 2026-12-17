import type { ReactNode } from "react";
import type { Failure, PublicApi, PublicConfig } from "./api";
import { DayStrip } from "./DayStrip";
import { explain } from "./errors";
import type { Translate } from "./messages";
import { noticeText } from "./notice-text";
import { partyLabel } from "./party-label";
import { pageBounds, startFor, visibleDays } from "./strip";
import { TimeList, type Times } from "./TimeList";
import { inputClass, primaryButton, secondaryButton } from "./ui-classes";
import type { Choice } from "./use-booking-choice";
import type { DayStripState } from "./use-day-strip";
import type { Details, FormErrors } from "./use-details";
import { useChooseForm } from "./use-choose-form";
import { Section } from "./ui";
import { ZonePicker } from "./ZonePicker";

interface ChooseProps {
  api: PublicApi;
  t: Translate;
  locale: string;
  ids: string;
  config: PublicConfig;
  today: string;
  maxDate: string | undefined;
  moved: boolean;
  alert: ReactNode;
  choice: Choice;
  days: DayStripState;
  details: Details;
  clearNotice(): void;
  onContinue(): void;
}

function DateField(props: { t: Translate; id: string; today: string; maxDate: string | undefined; value: string; onPick(date: string): void }) {
  const { t, id, today, maxDate, value, onPick } = props;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-medium">
        {t("field.date")}
      </label>
      <input
        id={id}
        type="date"
        required
        min={today}
        max={maxDate}
        value={value}
        onChange={(e) => onPick(e.target.value)}
        className={inputClass}
      />
    </div>
  );
}

function PartyField(props: { t: Translate; id: string; config: PublicConfig; value: Choice["party"]; onChange(party: Choice["party"]): void }) {
  const { t, id, config, value, onChange } = props;
  const sizes = [];
  for (let n = config.minPartySize; n <= config.maxPartySize; n += 1) sizes.push(n);
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-medium">
        {t("field.party")}
      </label>
      <select
        id={id}
        value={String(value)}
        onChange={(e) => onChange(e.target.value === "more" ? "more" : Number(e.target.value))}
        className={inputClass}
      >
        {sizes.map((n) => (
          <option key={n} value={n}>
            {partyLabel(t, n)}
          </option>
        ))}
        <option value="more">{t("field.partyMore", { n: config.maxPartySize })}</option>
      </select>
    </div>
  );
}

function LargePartyNotice({ t, config }: { t: Translate; config: PublicConfig }) {
  const { phone } = config.venue;
  const n = config.maxPartySize;
  return <p role="status">{phone ? t("party.largePhone", { n, phone }) : t("party.large", { n })}</p>;
}

/** The strip of days under the date and party, or the note that a party this large books by phone. */
function DaysArea(props: {
  t: Translate;
  locale: string;
  config: PublicConfig;
  today: string;
  maxDate: string | undefined;
  party: Choice["party"];
  days: DayStripState;
  onPick(date: string): void;
}) {
  const { t, locale, config, today, maxDate, party, days, onPick } = props;
  const { strip, stripFrom, setStripFrom, date } = days;
  if (party === "more") return <LargePartyNotice t={t} config={config} />;
  if (strip.kind === "loading") return <p role="status">{t("strip.loading")}</p>;
  if (strip.kind === "hidden") return null;
  const { prev, next } = pageBounds({ from: stripFrom, today, last: maxDate });
  return (
    <DayStrip
      days={visibleDays(strip.days)}
      selected={date}
      t={t}
      locale={locale}
      onSelect={onPick}
      onPrev={prev ? () => setStripFrom(prev) : undefined}
      onNext={next ? () => setStripFrom(next) : undefined}
    />
  );
}

/** The zone, when there is a choice, and the times, with the way to the next free day when this one has none. */
function TimePicks(props: {
  t: Translate;
  ids: string;
  zones: string[];
  party: number;
  choice: Choice;
  times: Times;
  timeError: FormErrors["time"];
  freeDay: string | null;
  explainFailure(failure: Failure): string;
  onChange(time: string): void;
  onRetry(): void;
  onPick(date: string): void;
}) {
  const { t, ids, zones, party, choice, times, timeError, freeDay } = props;
  return (
    <>
      {zones.length > 0 && <ZonePicker t={t} name={`${ids}-zone`} zones={zones} value={choice.zone} onChange={choice.setZone} />}
      <fieldset className="space-y-2" aria-describedby={timeError ? `${ids}-time-error` : undefined}>
        <legend className="font-medium">{t("field.time")}</legend>
        <TimeList
          times={times}
          t={t}
          party={party}
          name={`${ids}-time`}
          value={choice.time}
          zone={choice.zone}
          onChange={props.onChange}
          explain={props.explainFailure}
          onRetry={props.onRetry}
        />
        {freeDay && (
          <button type="button" className={secondaryButton} onClick={() => props.onPick(freeDay)}>
            {t("strip.nextFree")}
          </button>
        )}
        {timeError && (
          <p id={`${ids}-time-error`} className="text-danger">
            {t(timeError)}
          </p>
        )}
      </fieldset>
    </>
  );
}

/** The date and the party side by side, while each has room for its value; one under the other at a large text size. */
function DateAndParty(props: {
  t: Translate;
  ids: string;
  config: PublicConfig;
  today: string;
  maxDate: string | undefined;
  choice: Choice;
  days: DayStripState;
  onPick(date: string): void;
}) {
  const { t, ids, config, today, maxDate, choice, days, onPick } = props;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-3">
      <DateField
        t={t}
        id={`${ids}-date`}
        today={today}
        maxDate={maxDate}
        value={days.date}
        onPick={(picked) => {
          onPick(picked);
          // A date outside the strip loads the strip from that date.
          if (picked) days.setStripFrom((from) => startFor(picked, from, today));
        }}
      />
      <PartyField
        t={t}
        id={`${ids}-party`}
        config={config}
        value={choice.party}
        onChange={(next) => {
          choice.setParty(next);
          choice.setTime("");
        }}
      />
    </div>
  );
}

/** The first step: date, party, a strip of days, the zone when there is a choice, and the times. */
export function ChooseStep(props: ChooseProps) {
  const { api, t, locale, ids, config, today, maxDate, moved, alert, choice, days, details, clearNotice, onContinue } = props;
  const { party } = choice;
  const { times, reload, freeDay, pick, choose } = useChooseForm({ api, config, choice, days, details, clearNotice, onContinue });

  return (
    <Section title={t("step.choose")} focus={moved}>
      {alert}
      <form className="space-y-4" onSubmit={choose} noValidate>
        <DateAndParty
          t={t}
          ids={ids}
          config={config}
          today={today}
          maxDate={maxDate}
          choice={choice}
          days={days}
          onPick={pick}
        />
        <DaysArea t={t} locale={locale} config={config} today={today} maxDate={maxDate} party={party} days={days} onPick={pick} />
        {party !== "more" && (
          <>
            <TimePicks
              t={t}
              ids={ids}
              zones={choice.zones}
              party={party}
              choice={choice}
              times={times}
              timeError={details.errors.time}
              freeDay={freeDay}
              explainFailure={(failure) => noticeText(t, config.venue.phone, explain(failure))}
              onChange={(value) => {
                choice.setTime(value);
                details.setErrors({});
              }}
              onRetry={reload}
              onPick={pick}
            />
            <button type="submit" className={primaryButton}>
              {t("action.continue")}
            </button>
          </>
        )}
      </form>
    </Section>
  );
}
