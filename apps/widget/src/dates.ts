// Dates as `YYYY-MM-DD` strings, the venue's calendar day. Arithmetic runs at UTC midnight, so the guest's
// time zone never moves a day.

const pad = (n: number) => String(n).padStart(2, "0");

export function todayLocal(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const asUtc = (date: string) => new Date(`${date}T00:00:00Z`);

export function addDays(date: string, days: number): string {
  const d = asUtc(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** ISO weekday, 1 for Monday to 7 for Sunday, as the config's `weekdays`. */
export function isoWeekday(date: string): number {
  return asUtc(date).getUTCDay() || 7;
}

export function formatDate(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    asUtc(date),
  );
}

export function formatDay(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    asUtc(date),
  );
}

/**
 * An instant, such as `changeableUntil`, on the guest's own clock. The hour is written on the 24-hour clock, like
 * every other time of the page: "20:00" beside "8:00 PM" reads as two different conventions.
 */
// TODO(widget): The change cutoff (changeableUntil) is written on the guest's own clock with no zone name, next to a booking time that is the venue's local time. A guest who opens the link while travelling reads "until 18:00" beside a "20:00" table and can misjudge the real cutoff by hours.
// Show it in the venue's zone (PublicReservation needs the zone) or add the zone name.
export function formatInstant(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

/** A length of time as the page's language writes it: "2 hours" for whole hours, else "90 minutes". */
export function formatSpan(minutes: number, locale: string): string {
  const whole = minutes >= 60 && minutes % 60 === 0;
  return new Intl.NumberFormat(locale, { style: "unit", unit: whole ? "hour" : "minute", unitDisplay: "long" }).format(
    whole ? minutes / 60 : minutes,
  );
}

/** The weekday as a short name ("mar", "Tue"), so Tuesday and Wednesday differ on a chip. */
export function formatWeekdayShort(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(asUtc(date));
}
