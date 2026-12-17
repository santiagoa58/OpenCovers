import type { PlanAnswer, PlanFix } from "@/lib/api";
import { applyEdits, type Plan, type PlanRow, refOf } from "@/lib/seating-draft";
import { joinParties } from "@/lib/seating-join";

/** The parties the suggestion seats together, by the tables they would share: each group becomes one party. */
function joinsOf(answer: PlanAnswer, byRef: Map<string, PlanRow>) {
  const groups = new Map<string, { refs: string[]; tables: string[] }>();
  for (const party of answer.parties) {
    const row = byRef.get(refOf(party));
    // Only parties the plan adds are joined: a booked party keeps its reservation.
    if (!(row && !row.stored && party.joined && party.tables.length)) continue;
    const key = [...party.tables].sort().join("\n");
    const group = groups.get(key) ?? { refs: [], tables: party.tables };
    group.refs.push(row.ref);
    groups.set(key, group);
  }
  return [...groups.values()].filter((group) => group.refs.length > 1);
}

/** What a suggestion would do to the plan as it stands. */
export function readSuggestion(answer: PlanAnswer, rows: PlanRow[]) {
  const byRef = new Map(rows.map((row) => [row.ref, row]));
  const joins = joinsOf(answer, byRef);
  const joined = new Set(joins.flatMap((group) => group.refs));
  const moves = answer.parties.flatMap((party) => {
    const row = byRef.get(refOf(party));
    return row && party.moved ? [{ row, tables: party.tables }] : [];
  });
  const suggestion = answer.suggestion;
  return {
    moves,
    moved: moves.filter(({ row }) => row.tables.length > 0).length,
    seated: moves.filter(({ row }) => row.tables.length === 0).length,
    without: answer.parties.flatMap((party) => {
      const row = byRef.get(refOf(party));
      return row && party.tables.length === 0 ? [row] : [];
    }),
    shorterVisits: suggestion?.shorterVisits ?? null,
    /** The parties the instructions seat together, each group to be one party. */
    joins,
    /** How many parties and guests that joins, and at which tables. */
    sharing: suggestion?.sharing ?? null,
    /** Who is still without a table because of what. */
    leftOut: (suggestion?.leftOut ?? []).flatMap(({ reason, ...ref }) => {
      const row = byRef.get(refOf(ref));
      return row ? [{ row, reason }] : [];
    }),
    shareOption: suggestion?.shareOption ?? null,
    edits: moves
      .filter(({ row }) => !joined.has(row.ref))
      .map(({ row, tables }): PlanFix["edits"][number] => ({ ...(row.stored ? { id: row.ref } : { clientId: row.ref }), tables })),
  };
}

export type Suggestion = ReturnType<typeof readSuggestion>;

/** The suggestion in the plan, as one step: everybody at their tables, and the parties it seats together joined. */
export const applySuggestion = (plan: Plan, rows: PlanRow[], read: Suggestion): Plan =>
  read.joins.reduce((next, { refs, tables }) => joinParties(next, refs, tables), applyEdits(plan, rows, read.edits));
