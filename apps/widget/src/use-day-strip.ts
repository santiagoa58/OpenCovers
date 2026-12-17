import { useEffect, useRef, useState } from "react";
import type { PublicApi, PublicDay } from "./api";
import type { Party } from "./use-booking-choice";
import { dateAfterPartyChange, STRIP_DAYS } from "./strip";

export type Strip = { kind: "loading" } | { kind: "ready"; days: PublicDay[] } | { kind: "hidden" };

// Until the first days answer arrives there is no date, and the times area says it is loading.
interface Start {
  date: string;
  starting: boolean;
}

const finished = (today: string) => (start: Start): Start =>
  start.starting ? { date: start.date || today, starting: false } : start;

/** The date after the first days answer: the guest's own, moved only when a changed party makes it unbookable. */
function dateFromDays(days: PublicDay[], current: string, today: string, partyChanged: boolean): string {
  if (!current) return days.find((day) => day.status === "available")?.date ?? today;
  return partyChanged ? dateAfterPartyChange(days, current) : current;
}

/**
 * The strip of days and the date. A guest who already picked a date keeps it, and so does a changed party while
 * that date can still be picked. One `/days` call per (from, party).
 */
export function useDayStrip(input: { api: PublicApi; party: Party; today: string }) {
  const { api, party, today } = input;
  const [strip, setStrip] = useState<Strip>({ kind: "loading" });
  // The first day of the strip.
  const [stripFrom, setStripFrom] = useState(today);
  const [start, setStart] = useState<Start>({ date: "", starting: true });
  const stripParty = useRef<Party | null>(null);
  const stripFailed = useRef(false);

  useEffect(() => {
    if (party === "more" || stripFailed.current) {
      setStart(finished(today));
      return;
    }
    let live = true;
    setStrip({ kind: "loading" });
    void api.days(stripFrom, STRIP_DAYS, party).then((result) => {
      if (!live) return;
      const partyChanged = stripParty.current !== null && stripParty.current !== party;
      stripParty.current = party;
      if (!result.ok) {
        stripFailed.current = true;
        setStrip({ kind: "hidden" });
        setStart((current) => ({ date: current.date || today, starting: false }));
        return;
      }
      const days = result.value.days;
      setStrip({ kind: "ready", days });
      setStart((current) => ({ date: dateFromDays(days, current.date, today, partyChanged), starting: false }));
    });
    return () => {
      live = false;
    };
  }, [api, stripFrom, party, today]);

  const setDate = (date: string) => setStart((current) => ({ ...current, date }));
  return { strip, stripFrom, setStripFrom, date: start.date, starting: start.starting, setDate };
}

export type DayStripState = ReturnType<typeof useDayStrip>;
