import { useId, useState } from "react";
import type { Created, PublicApi, PublicConfig } from "./api";
import { AlertBox } from "./AlertBox";
import { ChooseStep } from "./ChooseStep";
import { addDays, todayLocal } from "./dates";
import { DetailsStep } from "./DetailsStep";
import type { Explanation } from "./errors";
import type { Translate } from "./messages";
import { noticeText } from "./notice-text";
import { SummaryStep } from "./SummaryStep";
import { useBookingChoice } from "./use-booking-choice";
import { useBookingStep } from "./use-booking-step";
import { useBook, useSubmitting } from "./use-booking-submit";
import { useDayStrip } from "./use-day-strip";
import { useDetails } from "./use-details";

/** The three steps of a booking, with everything the guest has picked or typed kept here while they move between. */
export function BookingForm(props: {
  api: PublicApi;
  t: Translate;
  locale: string;
  config: PublicConfig;
  onDone(created: Created): void;
}) {
  const { api, t, locale, config, onDone } = props;
  const ids = useId();
  const today = todayLocal();
  const maxDate = config.maxAdvanceDays === null ? undefined : addDays(today, config.maxAdvanceDays);
  const { step, moved, setStep } = useBookingStep();
  const choice = useBookingChoice(config);
  const days = useDayStrip({ api, party: choice.party, today });
  const details = useDetails();
  const [notice, setNotice] = useState<Explanation | null>(null);
  const submitting = useSubmitting(api, config.challenge);
  const book = useBook({ submitting, choice, details, date: days.date, setNotice, setStep, onDone });
  const alert = <AlertBox text={notice ? noticeText(t, config.venue.phone, notice) : null} />;

  if (step === "choose") {
    return (
      <ChooseStep
        {...{ api, t, locale, ids, config, today, maxDate, moved, alert, choice, days, details }}
        clearNotice={() => setNotice(null)}
        onContinue={() => setStep("summary")}
      />
    );
  }
  if (step === "summary") {
    return (
      <SummaryStep
        {...{ t, locale, config, choice }}
        date={days.date}
        onEdit={() => setStep("choose")}
        onContinue={() => setStep("details")}
      />
    );
  }
  return (
    <DetailsStep
      {...{ t, locale, ids, config, choice, details, alert }}
      date={days.date}
      sending={submitting.sending}
      tries={submitting.tries}
      onBook={book}
      onBack={() => {
        setNotice(null);
        setStep("summary");
      }}
    />
  );
}
