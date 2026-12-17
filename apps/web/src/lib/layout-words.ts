import { currentLocale, t } from "@/i18n";
import type { LayoutChanges, LayoutChoice, Layouts, LayoutSchedule, Table } from "@/lib/api";
import { shiftIso, venueMoment } from "@/lib/date";
import { formatClockTime } from "@/lib/time-format";
import { formatDays } from "@/lib/weekdays";
import { useUiStore } from "@/stores/ui-store";

const clock = (time: string) => formatClockTime(time, useUiStore.getState().timeFormat);

/** "Sat, Dec 20", with the year only when it is not this one. */
export function shortDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  const thisYear = Number(venueMoment(new Date().toISOString()).date.slice(0, 4));
  return new Intl.DateTimeFormat(currentLocale(), {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(year === thisYear ? {} : { year: "numeric" }),
  }).format(new Date(year, month - 1, day));
}

/** The name staff gave a layout, or "Normal". With changes made just for a time it says so. */
export function layoutName(view: Pick<Layouts, "layouts">, layoutId: string | null, changed = false): string {
  const name = view.layouts.find((layout) => layout.id === layoutId)?.name ?? t("layouts.normal");
  return changed ? t("layouts.withChanges", { name }) : name;
}

/** A moment in the restaurant's own time. */
type Moment = ReturnType<typeof venueMoment>;

/** "until 23:30", or with its date when that is a day or more after the moment looked at, which is now unless `from` says. */
function untilParts(until: string, lastDate: string | null, from: Moment = venueMoment(new Date().toISOString())): { time: string; date: string | null; midnight: boolean } {
  const { date, time } = venueMoment(until);
  const near = date <= from.date || (date === shiftIso(from.date, 1) && time <= from.time);
  return { time: clock(time), midnight: time === "00:00", date: near ? null : shortDate(lastDate ?? date) };
}

/** What is on, as a sentence: "Rain is on until 23:30." */
export function onNowText(view: Layouts): string {
  const { layoutId, changed, until, lastDate, reason } = view.on;
  const name = layoutName(view, layoutId, changed);
  if (!until) return reason === "choice" ? t("layouts.said.open", { name }) : t("layouts.said.on", { name });
  const { time, date, midnight } = untilParts(until, lastDate);
  if (date) return t("layouts.said.untilDate", { name, date });
  return midnight ? t("layouts.said.untilMidnight", { name }) : t("layouts.said.untilTime", { name, time });
}

/**
 * Why the layout is on and until when, for the line beside its name. Nothing for the normal plan when nobody chose it.
 * `at` is the moment the screen shows, when that is not now.
 */
export function whyText({ on }: Layouts, at?: Moment): string | null {
  if (on.reason === "normal") return null;
  const ends = on.until ? untilParts(on.until, on.lastDate, at) : null;
  if (on.reason === "schedule") {
    if (!ends) return t("layouts.why.scheduled");
    if (ends.date) return t("layouts.why.scheduledDate", { date: ends.date });
    return ends.midnight ? t("layouts.why.scheduledMidnight") : t("layouts.why.scheduledTime", { time: ends.time });
  }
  const name = on.by ?? "";
  if (!ends) return t("layouts.why.open", { name });
  if (ends.date) return t("layouts.why.untilDate", { date: ends.date, name });
  return ends.midnight ? t("layouts.why.untilMidnight", { name }) : t("layouts.why.untilTime", { time: ends.time, name });
}

/** What a layout changes, in a few words: "3 tables closed · T1 + T2 joined". */
export function changesText(changes: LayoutChanges, tables: Table[]): string {
  const names = new Map(tables.map((table) => [table.id, table.name]));
  // An extra table stands where it was put: that is its place, not a move.
  const moves = changes.moved.filter((place) => !changes.extra.includes(place.id)).length;
  const parts = [
    changes.closed.length > 0 && t("layouts.has.closed", { count: changes.closed.length }),
    ...changes.joins.map((join) => t("layouts.has.joined", { tables: join.tables.map((id) => names.get(id) ?? "").join(" + ") })),
    changes.extra.length > 0 && t("layouts.has.extra", { count: changes.extra.length }),
    moves > 0 && t("layouts.has.moved", { count: moves }),
  ].filter((part): part is string => Boolean(part));
  return parts.length ? parts.join(" · ") : t("layouts.has.nothing");
}

/** The dates of a schedule: one day, a range, or an open end on either side. */
function dateRangeText(from: string | null, until: string | null): string | null {
  if (from && until) {
    return from === until ? shortDate(from) : t("layouts.dates.between", { from: shortDate(from), until: shortDate(until) });
  }
  if (from) return t("layouts.dates.from", { from: shortDate(from) });
  if (until) return t("layouts.dates.until", { until: shortDate(until) });
  return null;
}

/** When a schedule applies: "Dec 1 to Mar 15 · Sat, Sun · 18:00 to 23:00". */
export function scheduleText({ from, until, days, start, end }: LayoutSchedule): string {
  const dates = dateRangeText(from, until);
  const hours = start && end ? t("layouts.hours.between", { start: clock(start), end: clock(end) }) : null;
  const weekdays = from && from === until ? null : formatDays(days);
  return [dates, weekdays, hours].filter(Boolean).join(" · ");
}

/** When a choice that is still to come applies: "Sat, Dec 20 · 18:00 to 23:30". */
export function plannedText({ date, allDay, startsAt, endsAt }: LayoutChoice): string {
  if (allDay || !endsAt) return shortDate(date);
  const [start, end] = [venueMoment(startsAt), venueMoment(endsAt)];
  return `${shortDate(start.date)} · ${t("layouts.hours.between", { start: clock(start.time), end: clock(end.time) })}`;
}
