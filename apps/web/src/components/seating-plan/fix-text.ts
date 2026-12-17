import type { PlanFix } from "@/lib/api";
import { refOf } from "@/lib/seating-draft";
import { stayText } from "./stay-text";
import type { WordsContext } from "./words-context";

type Edit = PlanFix["edits"][number];

/** Two parties trade tables. */
function swapText(first: Edit, second: Edit, owner: string, { t, name, at }: WordsContext): string {
  const ref = refOf(first);
  const words = { other: name(ref), there: at(first.tables ?? []), tables: at(second.tables ?? []) };
  return refOf(second) === owner ? t("seating.fix.swap", words) : t("seating.fix.swapOthers", { ...words, name: name(refOf(second)) });
}

/** A party keeps its table for a shorter time, and maybe sits somewhere else meanwhile. */
function shortenText(way: PlanFix, first: Edit, owner: string, { t, name, at, byRef }: WordsContext): string {
  const cut = way.edits.find((edit) => edit.durationMinutes) ?? first;
  const seat = way.edits.find((edit) => edit.tables);
  const stay = stayText(cut.durationMinutes ?? 0, t);
  if (refOf(cut) === owner) return seat ? t("seating.fix.stayAt", { stay, tables: at(seat.tables ?? []) }) : t("seating.fix.stay", { stay });
  const whose = name(refOf(cut));
  return seat
    ? t("seating.fix.stayOtherAt", { name: whose, stay, tables: at(seat.tables ?? []) })
    : t("seating.fix.stayOther", { name: whose, stay, before: stayText(byRef.get(refOf(cut))?.stay ?? 0, t) });
}

/** A party comes at another time, and maybe sits somewhere else. */
function timeText(first: Edit, own: boolean, { t, name, at, displayTime }: WordsContext): string {
  const time = displayTime(first.time ?? "");
  const tables = at(first.tables ?? []);
  const who = name(refOf(first));
  if (own) return first.tables ? t("seating.fix.timeAt", { time, tables }) : t("seating.fix.time", { time });
  return first.tables ? t("seating.fix.timeOtherAt", { name: who, time, tables }) : t("seating.fix.timeOther", { name: who, time });
}

/** One value a way out changes: what it is, what it is now and what it becomes. */
export interface FixChange {
  what: string;
  before: string;
  after: string;
}

/** What a way out changes, party by party, as now and after: the person sees all of it before taking it. */
export function fixChanges(way: PlanFix, { t, name, at, displayTime, byRef }: WordsContext): { name: string; changes: FixChange[] }[] {
  return way.edits.map((edit) => {
    const now = byRef.get(refOf(edit));
    const changes: FixChange[] = [];
    if (edit.time !== undefined) changes.push({ what: t("seating.change.time"), before: displayTime(now?.time ?? ""), after: displayTime(edit.time) });
    if (edit.tables !== undefined) {
      changes.push({ what: t("seating.change.table"), before: now?.tables.length ? at(now.tables) : t("seating.noTable"), after: at(edit.tables) });
    }
    if (edit.durationMinutes !== undefined) {
      changes.push({ what: t("seating.change.stay"), before: stayText(now?.stay ?? 0, t), after: stayText(edit.durationMinutes, t) });
    }
    return { name: name(refOf(edit)), changes };
  });
}

/** A way out as the thing it does, seen from the party `owner`. Anybody else it touches is named. */
export function fixText(way: PlanFix, owner: string, context: WordsContext): string {
  const { t, name, at, byRef } = context;
  const [first, second] = way.edits;
  if (!first) return "";
  if (way.kind === "move" && second) return swapText(first, second, owner, context);
  if (way.kind === "stay") return shortenText(way, first, owner, context);
  const ref = refOf(first);
  const own = ref === owner;
  if (way.kind === "time") return timeText(first, own, context);
  const tables = at(first.tables ?? []);
  if (!own) return t("seating.fix.moveOther", { name: name(ref), tables });
  return byRef.get(ref)?.tables.length ? t("seating.fix.moveHere", { tables }) : t("seating.fix.seat", { tables });
}
