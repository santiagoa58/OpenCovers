import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicApi } from "./api";
import { isoWeekday } from "./dates";
import type { Times } from "./TimeList";
import type { Party } from "./use-booking-choice";

/** The times area when no request is needed: no date yet, a party too large to book online, or a closed weekday. */
function timesWithoutRequest(input: { date: string; party: Party; starting: boolean; weekdays: number[] }): Times | null {
  const { date, party, starting, weekdays } = input;
  if (!date && starting) return { kind: "loading" };
  if (!date || party === "more") return { kind: "pick-date" };
  if (!weekdays.includes(isoWeekday(date))) return { kind: "closed" };
  return null;
}

/** Whether the date has no time to offer, so the guest is pointed to the next free day. */
export function hasNoFreeTime(times: Times, party: Party): boolean {
  if (party === "more") return false;
  return times.kind === "closed" || (times.kind === "loaded" && times.times.length === 0 && !times.reason);
}

/**
 * The bookable times of the chosen date. Asked again when the date, the party or the zone changes, and on every
 * return to the times step (the step mounts this again), so slots that went stale while the guest filled in the
 * details (taken, or inside the lead time by now) are never listed again. Only the latest request is heard.
 */
export function useTimes(input: {
  api: PublicApi;
  weekdays: number[];
  date: string;
  party: Party;
  zone: string;
  starting: boolean;
  setTime(update: (current: string) => string): void;
}) {
  const { api, weekdays, date, party, zone, starting, setTime } = input;
  const [fetched, setFetched] = useState<Times>({ kind: "loading" });
  const latest = useRef(0);

  const load = useCallback(() => {
    if (!date || party === "more" || !weekdays.includes(isoWeekday(date))) return;
    latest.current += 1;
    const request = latest.current;
    setFetched({ kind: "loading" });
    void api.availability(date, party, zone || undefined).then((result) => {
      if (request !== latest.current) return;
      if (!result.ok) return setFetched({ kind: "failed", failure: result.failure });
      const listed = result.value.times;
      setFetched({ kind: "loaded", times: listed, slots: result.value.slots ?? null, reason: result.value.reason ?? null });
      // A chosen time that this answer no longer lists (another zone) is cleared.
      setTime((current) => (current && !listed.includes(current) ? "" : current));
    });
  }, [api, weekdays, date, party, zone, setTime]);

  useEffect(() => {
    load();
    return () => {
      latest.current += 1;
    };
  }, [load]);

  const times = timesWithoutRequest({ date, party, starting, weekdays }) ?? fetched;
  return { times, reload: load };
}
