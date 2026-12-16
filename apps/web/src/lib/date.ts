import { currentLocale, t } from "@/i18n";

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// The venue the person is working in keeps its own clock. The dashboard sets its time zone here, so "today" is the
// venue's day everywhere a date is named, not the day of the phone or laptop it is read on.
let venueTimezone: string | undefined;

/** Tell the date helpers which time zone "today" and "now" are read in; nothing for the device's own. */
export function setVenueTimezone(timezone: string | undefined): void {
  venueTimezone = timezone;
}

/** Today in the venue's time zone when one is set, else on this device. */
export function todayIso(): string {
  return venueTimezone ? venueNow(venueTimezone).date : toIsoDate(new Date());
}

/** The date and the time of day of an instant, read the same way as `todayIso`. */
export function venueMoment(iso: string): { date: string; time: string } {
  return venueNow(venueTimezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone, new Date(iso));
}

/** The time now (HH:MM), read the same way as `todayIso`. */
export function nowTime(): string {
  if (venueTimezone) return venueNow(venueTimezone).time;
  const now = new Date();
  const h = String(now.getHours()).padStart(2, "0");
  const m = String(now.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

export function parseIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** `iso` moved by `days` calendar days (DST-safe: works on the local date, not on milliseconds). */
export function shiftIso(iso: string, days: number): string {
  const date = parseIso(iso);
  date.setDate(date.getDate() + days);
  return toIsoDate(date);
}

/** "Wednesday, November 18" or "miércoles, 18 de noviembre", in the language of the app. */
export function longDate(iso: string): string {
  return new Intl.DateTimeFormat(currentLocale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(parseIso(iso));
}

/**
 * The day of a moment, short and friendly: "Thu, Dec 24" or "jue, 24 dic", with the year when it is not this year's.
 * For when something happened or ends, where the time of day does not matter.
 */
export function shortDay(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat(currentLocale(), {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  }).format(date);
}

/** A date and time as one string, in the language of the app: "11/19/2026, 4:09:00 PM" or "19/11/2026, 16:09:00". */
export function dateTime(iso: string, options?: Intl.DateTimeFormatOptions): string {
  return new Date(iso).toLocaleString(currentLocale(), options);
}

/** Time elapsed since `iso`, short: "<1m", "12m", "1h 5m", "2d" ("<1 min", "12 min", "1 h 5 min", "2 d"). */
export function elapsed(iso: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return t("dates.elapsed.lessThanMinute");
  if (minutes < 60) return t("dates.elapsed.minutes", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return minutes % 60 === 0
      ? t("dates.elapsed.hours", { count: hours })
      : t("dates.elapsed.hoursMinutes", { hours, minutes: minutes % 60 });
  }
  return t("dates.elapsed.days", { count: Math.floor(hours / 24) });
}

/** Calendar date and clock time in the venue timezone, not the staff device timezone. */
export function venueNow(timezone: string, instant = new Date()): { date: string; time: string } {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(instant);
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
    return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
  } catch {
    return { date: toIsoDate(instant), time: `${String(instant.getHours()).padStart(2, "0")}:${String(instant.getMinutes()).padStart(2, "0")}` };
  }
}

/** The next quarter of an hour after `time` (HH:MM), the time a booking taken now most often starts from. */
export function nextQuarter(time: string): string {
  const total = Math.min(23 * 60 + 45, Math.ceil((Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + 1) / 15) * 15);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
