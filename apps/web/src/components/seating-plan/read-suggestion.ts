import type { PlanAnswer, PlanFix } from "@/lib/api";
import { refOf, type PlanRow } from "@/lib/seating-draft";

/** What a suggestion would do to the plan as it stands. */
export function readSuggestion(answer: PlanAnswer, rows: PlanRow[]) {
  const byRef = new Map(rows.map((row) => [row.ref, row]));
  const moves = answer.parties.flatMap((party) => {
    const row = byRef.get(refOf(party));
    return row && party.moved ? [{ row, tables: party.tables }] : [];
  });
  return {
    moves,
    moved: moves.filter(({ row }) => row.tables.length > 0).length,
    seated: moves.filter(({ row }) => row.tables.length === 0).length,
    without: answer.parties.flatMap((party) => {
      const row = byRef.get(refOf(party));
      return row && party.tables.length === 0 ? [row] : [];
    }),
    complete: answer.suggestion?.complete ?? true,
    shorterVisits: answer.suggestion?.shorterVisits ?? null,
    edits: moves.map(({ row, tables }): PlanFix["edits"][number] => (row.stored ? { id: row.ref, tables } : { clientId: row.ref, tables })),
  };
}

export type Suggestion = ReturnType<typeof readSuggestion>;
