import { toneOf, type CanvasTable, type TableTone } from "./canvas-model";

/** The people seated now: the parties at seated tables, those over their time included. */
export function seatedCovers(tables: CanvasTable[]): number {
  return tables.reduce((count, table) => {
    const tone = toneOf(table);
    return count + (tone === "seated" || tone === "overdue" ? (table.partySize ?? 0) : 0);
  }, 0);
}

/** How many tables are in each state, the closed ones apart, and how many people are seated. */
export function roomCounts(tables: CanvasTable[]) {
  const counts = new Map<TableTone, number>();
  const closed = tables.filter((table) => table.closed && !table.occupied).length;
  for (const table of tables) if (!table.closed || table.occupied) counts.set(toneOf(table), (counts.get(toneOf(table)) ?? 0) + 1);
  return { counts, closed, covers: seatedCovers(tables) };
}
