import type { PlanAnswer, PlanProblem } from "@/lib/api";
import { refOf, type PlanRow } from "@/lib/seating-draft";

/** A party that only needs a table is work to do. Anything else is something that cannot be: two things at once, or a rule. */
export const isWaiting = (problem: PlanProblem) => problem.kind === "no_table" || problem.kind === "not_enough_seats" || problem.kind === "table_unavailable";
export type PlanMark = "waiting" | "conflict";

/** The problems that are about parties on screen. What a colleague changed is said from the day on screen instead, which also knows what they changed it to. */
export function shownProblems(answer: PlanAnswer | undefined, byRef: Map<string, PlanRow>): PlanProblem[] {
  return (answer?.problems ?? []).filter((problem) => problem.kind !== "reservation_changed" && problem.parties.every((party) => byRef.has(refOf(party))));
}

/** The engine saw a booking change that the day on screen does not show yet. */
export const sawChange = (answer: PlanAnswer | undefined) => (answer?.problems ?? []).some((problem) => problem.kind === "reservation_changed");

/** Which parties wait for a table and which are in conflict. A conflict wins over waiting. */
export function planMarks(problems: PlanProblem[], elsewhere: PlanRow[]): Map<string, PlanMark> {
  const marks = new Map<string, PlanMark>();
  for (const problem of problems.filter(isWaiting)) for (const party of problem.parties) marks.set(refOf(party), "waiting");
  for (const problem of problems) if (!isWaiting(problem)) for (const party of problem.parties) marks.set(refOf(party), "conflict");
  for (const row of elsewhere) marks.set(row.ref, "conflict");
  return marks;
}

/**
 * A floor layout can leave parties without their table that the plan has not touched. They are shown with their ways
 * out, and the rest of the plan can be saved without them.
 */
function isUntouched({ kind, parties }: PlanProblem, byRef: Map<string, PlanRow>): boolean {
  if (kind !== "table_unavailable" && kind !== "table_too_small") return false;
  return parties.every((party) => {
    const row = byRef.get(refOf(party));
    return row?.stored && row.changed.length === 0 && !row.pinned;
  });
}

/** What keeps the plan from being applied, and what does not. */
export function countProblems(problems: PlanProblem[], elsewhere: PlanRow[], byRef: Map<string, PlanRow>) {
  const inTheWay = problems.filter((problem) => !isUntouched(problem, byRef));
  const waiting = inTheWay.filter(isWaiting).length;
  return {
    waiting,
    conflicts: inTheWay.length - waiting + elsewhere.length,
    needTable: problems.length - inTheWay.length,
  };
}
