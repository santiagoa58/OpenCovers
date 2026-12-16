import type { Translate } from "@/i18n";
import { apiErrorText, unavailableText } from "@/lib/error-message";
import type { PlanFix, PlanProblem, Table } from "@/lib/api";
import { refOf, type PlanRow } from "@/lib/seating-draft";

/** "1 h 45 min": how long a party keeps its table. */
export function stayText(minutes: number, t: Translate): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return t("dates.elapsed.minutes", { count: rest });
  return rest === 0 ? t("dates.elapsed.hours", { count: hours }) : t("dates.elapsed.hoursMinutes", { hours, minutes: rest });
}

/** How the plan names its parties and tables, the same in every sentence about them. */
export function planWords(rows: PlanRow[], tables: Table[], t: Translate, displayTime: (time: string) => string) {
  const byRef = new Map(rows.map((row) => [row.ref, row]));
  const byId = new Map(tables.map((table) => [table.id, table]));
  const name = (ref: string) => byRef.get(ref)?.name || t("seating.noName");
  /** Joined tables of different rooms say which room each one is in. */
  const at = (ids: string[]) => {
    const rooms = new Set(ids.map((id) => byId.get(id)?.zone ?? ""));
    return ids
      .map((id) => {
        const table = byId.get(id);
        if (!table) return t("seating.removedTable");
        return rooms.size > 1 && table.zone ? `${table.name} (${table.zone})` : table.name;
      })
      .join(" + ");
  };

  /**
   * What is wrong, said under the party it is about, so the party is not named again. A party that only has no table
   * gets no sentence: its row already says so.
   */
  function problem(issue: PlanProblem): string | null {
    const [, second] = issue.parties.map(refOf);
    switch (issue.kind) {
      case "not_enough_seats":
        return t("seating.problem.not_enough_seats", {
          time: displayTime(issue.time),
          guests: t("common.guests", { count: issue.guests }),
          seats: t("common.seats", { count: issue.seats }),
        });
      case "table_clash":
        return t("seating.problem.table_clash", {
          other: name(second ?? ""),
          tables: at(issue.tables),
          from: displayTime(issue.from),
          to: displayTime(issue.to),
        });
      case "table_held":
        return t("seating.problem.table_held", { tables: at(issue.tables), from: displayTime(issue.from), to: displayTime(issue.to) });
      case "table_too_small":
        return t("seating.problem.table_too_small", { tables: at(issue.tables), seats: t("common.seats", { count: issue.seats }) });
      case "table_removed":
        return t("seating.problem.table_removed");
      case "table_unavailable": {
        // Midnight ends whole days, which can be weeks from now, so it is not said as a time.
        const until = issue.until && issue.until !== "00:00" ? displayTime(issue.until) : null;
        return unavailableText(issue.tables.map((id) => ({ id, name: at([id]), reason: issue.reason, with: issue.with, until })));
      }
      case "not_bookable":
        return apiErrorText(issue.reason.code) ?? issue.reason.message;
      default:
        return null;
    }
  }

  /** A way out as the thing it does, seen from the party `owner`. Anybody else it touches is named. */
  function fix(way: PlanFix, owner: string): string {
    const [first, second] = way.edits;
    if (!first) return "";
    const ref = refOf(first);
    const own = ref === owner;
    const tables = at(first.tables ?? []);
    if (way.kind === "move" && second) {
      const words = { other: name(ref), there: tables, tables: at(second.tables ?? []) };
      return refOf(second) === owner ? t("seating.fix.swap", words) : t("seating.fix.swapOthers", { ...words, name: name(refOf(second)) });
    }
    if (way.kind === "stay") {
      const cut = way.edits.find((edit) => edit.durationMinutes) ?? first;
      const seat = way.edits.find((edit) => edit.tables);
      const stay = stayText(cut.durationMinutes ?? 0, t);
      if (refOf(cut) === owner) return seat ? t("seating.fix.stayAt", { stay, tables: at(seat.tables ?? []) }) : t("seating.fix.stay", { stay });
      const whose = name(refOf(cut));
      return seat
        ? t("seating.fix.stayOtherAt", { name: whose, stay, tables: at(seat.tables ?? []) })
        : t("seating.fix.stayOther", { name: whose, stay, before: stayText(byRef.get(refOf(cut))?.stay ?? 0, t) });
    }
    if (way.kind === "time") {
      const time = displayTime(first.time ?? "");
      if (own) return first.tables ? t("seating.fix.timeAt", { time, tables }) : t("seating.fix.time", { time });
      return first.tables ? t("seating.fix.timeOtherAt", { name: name(ref), time, tables }) : t("seating.fix.timeOther", { name: name(ref), time });
    }
    if (!own) return t("seating.fix.moveOther", { name: name(ref), tables });
    return byRef.get(ref)?.tables.length ? t("seating.fix.moveHere", { tables }) : t("seating.fix.seat", { tables });
  }

  /** "asked for Terrace": said beside a table the party is offered in another area than the one it asked for. */
  function askedFor(ref: string, ids: string[]): string | null {
    const zone = byRef.get(ref)?.stored?.zone;
    return zone && ids.some((id) => byId.get(id)?.zone !== zone) ? t("seating.askedFor", { zone }) : null;
  }

  return { name, at, problem, fix, askedFor };
}

export type PlanWords = ReturnType<typeof planWords>;
