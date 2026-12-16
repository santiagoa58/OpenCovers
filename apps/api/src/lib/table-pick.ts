import { type Box, standTogether } from "./table-places";

export interface PickTable {
  id: string;
  seats: number;
  name?: string;
}

const collator = new Intl.Collator("en", { numeric: true });

/** The fixed order of two tables that are equal in every other way: by name as people count ("T2" before "T10"), then by id. */
export function compareTables(a: PickTable, b: PickTable): number {
  return collator.compare(a.name ?? "", b.name ?? "") || compareIds(a.id, b.id);
}

function compareIds(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * The table a party is given by itself: the smallest free one that seats it, then the first by name. Null when no
 * single table does. Tables are never joined by themselves: that is the person's choice, offered by `joinTables`.
 * A join a floor layout sets up is one table here.
 */
export function pickTables(free: PickTable[], partySize: number): string[] | null {
  const fits = free.filter((table) => table.seats >= partySize).sort((a, b) => a.seats - b.seats || compareTables(a, b));
  return fits.length ? [fits[0].id] : null;
}

/** A table that can be offered joined with others: its area and where it stands. */
export interface JoinTable extends PickTable {
  zone: string;
  boxes?: Box[];
}

/** How many sets of tables a join may look at. It counts sets and never time, so every machine gives one answer. */
const JOIN_SETS = 20_000;

/** Two tables that can be pushed together: one area, standing next to each other. Where one is not placed, the area decides. */
function besides(a: JoinTable, b: JoinTable, room: Box[]): boolean {
  if (a.zone !== b.zone) return false;
  if (!a.boxes?.length || !b.boxes?.length) return true;
  return a.boxes.some((one) => b.boxes?.some((other) => standTogether(one, other, room)));
}

const seatsIn = (set: JoinTable[]) => set.reduce((sum, table) => sum + table.seats, 0);

/** Whether join `a` is better than `b`: fewer spare seats, then the tables that come first by name. */
function better(a: JoinTable[], b: JoinTable[] | null): boolean {
  if (b === null) return true;
  if (seatsIn(a) !== seatsIn(b)) return seatsIn(a) < seatsIn(b);
  const [x, y] = [[...a].sort(compareTables), [...b].sort(compareTables)];
  const first = x.map((table, i) => compareTables(table, y[i])).find((order) => order !== 0) ?? 0;
  return first < 0;
}

/** One round of the search: every set one table larger, the best that seats the party, and the ones that still do not. */
class JoinSearch {
  looked = 0;
  private readonly next: number[][];

  constructor(
    private readonly sorted: JoinTable[],
    room: Box[],
    private readonly partySize: number,
  ) {
    this.next = sorted.map((table) => sorted.flatMap((other, j) => (other !== table && besides(table, other, room) ? [j] : [])));
  }

  grow(frontier: number[][]): { best: JoinTable[] | null; grown: number[][] } {
    const seen = new Set<string>();
    const grown: number[][] = [];
    let best: JoinTable[] | null = null;
    for (const set of frontier) {
      for (const j of new Set(set.flatMap((i) => this.next[i]))) {
        const wider = [...set, j].sort((a, b) => a - b);
        const key = wider.join(",");
        if (set.includes(j) || seen.has(key) || this.looked >= JOIN_SETS) continue;
        seen.add(key);
        this.looked++;
        const tables = wider.map((i) => this.sorted[i]);
        if (seatsIn(tables) < this.partySize) grown.push(wider);
        else if (better(tables, best)) best = tables;
      }
    }
    return { best, grown };
  }
}

/**
 * Tables to join for a party no single table seats: the fewest tables of one area that stand next to each other, then
 * the fewest spare seats. Null when there are none. `room` is every table on the floor, so a table between two others
 * keeps them apart even when it is taken.
 */
export function joinTables(free: JoinTable[], partySize: number, room: Box[] = free.flatMap((table) => table.boxes ?? [])): string[] | null {
  const sorted = [...free].sort(compareTables);
  const search = new JoinSearch(sorted, room, partySize);
  let frontier = sorted.map((_, i) => [i]);
  while (frontier.length && search.looked < JOIN_SETS) {
    const { best, grown } = search.grow(frontier);
    if (best) return best.map((table) => table.id);
    frontier = grown;
  }
  return null;
}
