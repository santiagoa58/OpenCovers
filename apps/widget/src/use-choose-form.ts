import type { FormEvent } from "react";
import type { PublicApi, PublicConfig } from "./api";
import { nextFreeDay } from "./strip";
import type { Choice } from "./use-booking-choice";
import type { DayStripState } from "./use-day-strip";
import type { Details } from "./use-details";
import { hasNoFreeTime, useTimes } from "./use-times";

/** The first step's logic: the times of the date, the next free day to offer, picking a day and moving on. */
export function useChooseForm(input: {
  api: PublicApi;
  config: PublicConfig;
  choice: Choice;
  days: DayStripState;
  details: Details;
  clearNotice(): void;
  onContinue(): void;
}) {
  const { api, config, choice, days, details, clearNotice, onContinue } = input;
  const { party, time } = choice;
  const { date, starting, setDate } = days;
  const { times, reload } = useTimes({
    api,
    weekdays: config.weekdays,
    date,
    party,
    zone: choice.zone,
    starting,
    setTime: choice.setTime,
  });
  const stripDays = days.strip.kind === "ready" ? days.strip.days : [];
  const freeDay = hasNoFreeTime(times, party) && date ? nextFreeDay(stripDays, date) : null;

  const pick = (day: string) => {
    setDate(day);
    choice.setTime("");
  };

  function choose(event: FormEvent) {
    event.preventDefault();
    clearNotice();
    if (!time || times.kind !== "loaded" || !times.times.includes(time)) {
      details.setErrors({ time: "validate.time" });
      return;
    }
    details.setErrors({});
    onContinue();
  }

  return { times, reload, freeDay, pick, choose };
}
