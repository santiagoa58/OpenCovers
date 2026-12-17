import type { Translate } from "@/i18n";
import type { PlanFix, PlanProblem, Table } from "@/lib/api";
import type { PlanRow } from "@/lib/seating-draft";
import { fixChanges, fixText } from "./fix-text";
import { problemText } from "./problem-text";
import type { WordsContext } from "./words-context";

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
  const context: WordsContext = { t, displayTime, byRef, name, at };

  /** "asked for Terrace": said beside a table the party is offered in another area than the one it asked for. */
  function askedFor(ref: string, ids: string[]): string | null {
    const zone = byRef.get(ref)?.stored?.zone;
    return zone && ids.some((id) => byId.get(id)?.zone !== zone) ? t("seating.askedFor", { zone }) : null;
  }

  return {
    name,
    at,
    problem: (issue: PlanProblem) => problemText(issue, context),
    fix: (way: PlanFix, owner: string) => fixText(way, owner, context),
    changes: (way: PlanFix) => fixChanges(way, context),
    askedFor,
  };
}

export type PlanWords = ReturnType<typeof planWords>;
