import { apiErrorText, unavailableText } from "@/lib/error-message";
import type { PlanProblem } from "@/lib/api";
import { refOf } from "@/lib/seating-draft";
import type { WordsContext } from "./words-context";

/**
 * What is wrong, said under the party it is about, so the party is not named again. A party that only has no table
 * gets no sentence: its row already says so.
 */
export function problemText(issue: PlanProblem, { t, displayTime, name, at }: WordsContext): string | null {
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
      const until = issue.until && displayTime(issue.until);
      return unavailableText(issue.tables.map((id) => ({ id, name: at([id]), reason: issue.reason, with: issue.with, until })));
    }
    case "not_bookable":
      return apiErrorText(issue.reason.code) ?? issue.reason.message;
    default:
      return null;
  }
}
