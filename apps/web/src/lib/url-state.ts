import { useEffect, useState, useSyncExternalStore } from "react";
import { nowTime, todayIso, venueNow } from "@/lib/date";

const EVENT = "opencovers:url-change";
export type HistoryMode = "push" | "replace";
export type UrlPatch = Record<string, string | null | undefined>;

/** One URL subscription for every screen, tab, and filter. Browser Back/Forward works without separate state stores. */
export function subscribeUrl(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("popstate", onChange);
  };
}

export function readUrlParam(name: string): string | null {
  return new URLSearchParams(window.location.search).get(name);
}

export function useUrlParam(name: string): string | null {
  return useSyncExternalStore(subscribeUrl, () => readUrlParam(name), () => null);
}

/** The address with only the supplied keys changed, as a path, query and hash. */
export function hrefWith(patch: UrlPatch): string {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null || value === "") url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  return url.pathname + url.search + url.hash;
}

/** Changes only the supplied keys; preserves unrelated query parameters and any invitation hash. */
export function setUrlParams(patch: UrlPatch, mode: HistoryMode = "push"): void {
  const next = hrefWith(patch);
  const current = window.location.pathname + window.location.search + window.location.hash;
  if (next === current) return;
  window.history[mode === "push" ? "pushState" : "replaceState"](window.history.state, "", next);
  window.dispatchEvent(new Event(EVENT));
}

export function validDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function useUrlDate(initialDate?: string): [string, (date: string) => void] {
  const value = useUrlParam("date");
  const fallback = initialDate !== undefined && validDate(initialDate) ? initialDate : todayIso();
  return [validDate(value) ? value : fallback, (date) => {
    if (validDate(date)) setUrlParams({ date });
  }];
}

export const validTime = (value: string | null): value is string =>
  Boolean(value && /^([01]\d|2[0-3]):[0-5]\d$/.test(value));

/** The wall clock, re-read on a timer so a screen left open keeps up with it. */
export function useNow(intervalMs = 15_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export interface FloorMoment {
  date: string;
  time: string;
  /** No time in the address and the venue's own day: the room as it is now, following the clock. */
  live: boolean;
  /** The time is in the address: somebody picked it, so nothing replaces it. */
  pinned: boolean;
  /** The venue's date today. */
  today: string;
  /** Another day: the time picked for the one before does not go along, the new day starts from its own. */
  setDate: (date: string) => void;
  /** Pins a time: the floor becomes a planning snapshot. Never added to Back history. */
  setTime: (time: string) => void;
  goLive: () => void;
}

/**
 * The instant the floor plan shows. A `time` in the address is a planning snapshot that survives a reload and a
 * shared link. Without one, on the venue's current day, the floor is live and follows the venue's clock.
 */
export function useFloorMoment(timezone?: string): FloorMoment {
  const dateParam = useUrlParam("date");
  const timeParam = useUrlParam("time");
  const now = useNow();
  const clock = timezone ? venueNow(timezone, now) : { date: todayIso(), time: nowTime() };
  const date = validDate(dateParam) ? dateParam : clock.date;
  const pinned = validTime(timeParam);
  return {
    date,
    time: pinned ? timeParam : clock.time,
    live: !pinned && date === clock.date,
    pinned,
    today: clock.date,
    setDate: (next) => {
      if (validDate(next)) setUrlParams({ date: next, time: null });
    },
    setTime: (next) => {
      if (validTime(next)) setUrlParams({ time: next }, "replace");
    },
    goLive: () => setUrlParams({ date: null, time: null }, "replace"),
  };
}

export function useUrlPartySize(): [number, (partySize: number) => void] {
  const value = useUrlParam("party");
  const number = value && /^\d+$/.test(value) ? Number(value) : 2;
  const partySize = Number.isSafeInteger(number) && number >= 1 && number <= 1000 ? number : 2;
  return [partySize, (next) => {
    if (Number.isSafeInteger(next) && next >= 1 && next <= 1000) setUrlParams({ party: String(next) });
  }];
}
