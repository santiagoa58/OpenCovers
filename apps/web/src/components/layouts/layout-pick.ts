import type { LayoutChanges, LayoutChoice, Layouts, LayoutWhen, Table } from "@/lib/api";
import type { Translate } from "@/i18n";
import { todayIso, venueMoment } from "@/lib/date";
import { layoutName, onNowText, plannedText, shortDate } from "@/lib/layout-words";

/** What to put on: a layout, the normal plan (null), or changes made just for that time. */
export interface LayoutPick {
  layoutId: string | null;
  changes?: LayoutChanges;
  extraTables?: Table[];
}

export type Length = "today" | "until" | "open" | "allDay" | "hours";

/**
 * For how long a pick is on to begin with: the whole day that is planned, or the rest of today. Changes that are on
 * already and are edited again keep the time they have: the hours of their day, or until the time they end.
 */
export function startLength(date: string | null, edited: LayoutChoice | null): { length: Length; hours?: { start: string; end: string }; until?: string } {
  if (date) {
    if (!edited?.endsAt || edited.allDay) return { length: "allDay" };
    return { length: "hours", hours: { start: venueMoment(edited.startsAt).time, end: venueMoment(edited.endsAt).time } };
  }
  if (!edited) return { length: "today" };
  if (!edited.endsAt) return { length: "open" };
  const until = venueMoment(edited.endsAt).time;
  // Midnight is where "Rest of today" ends.
  return until === "00:00" ? { length: "today" } : { length: "until", until };
}

/** What a change of the layout in use says once it is done: what is on now, or what is planned, and what comes after it. */
export function saidAfter(view: Layouts, date: string | null, pick: LayoutPick, t: Translate): string {
  const { layoutId, changed, reason } = view.on;
  // A plan for all of today has begun already.
  const begun = date === todayIso() && reason === "choice" && layoutId === pick.layoutId && changed === Boolean(pick.changes);
  if (date && !begun) return t("layouts.said.planned", { name: layoutName(view, pick.layoutId, Boolean(pick.changes)), date: shortDate(date) });
  const now = Date.now();
  const next = view.choices.find((choice) => Date.parse(choice.startsAt) > now);
  const said = onNowText(view);
  return next ? `${said} ${t("layouts.said.next", { name: layoutName(view, next.layoutId, Boolean(next.changes)), date: plannedText(next) })}` : said;
}

/** When the layout is on: a day (all of it or some hours), or from now until today's end, a time, or for good. */
export function layoutWhen(date: string | null, length: Length, until: string, hours: { start: string; end: string }): LayoutWhen {
  if (date) return { date, ...(length === "hours" ? hours : {}) };
  if (length === "today") return { now: true, until: "today" };
  return { now: true, until: length === "until" ? until : null };
}
