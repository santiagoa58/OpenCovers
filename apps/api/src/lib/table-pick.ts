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
 * The tables a party gets out of the free ones: the fewest tables, then the fewest spare seats, then the smaller
 * tables, then the order of their names. Null when the free tables cannot seat the party.
 *
 * Tables of one size are interchangeable here, so it works on how many of each size to take. `sums[i][n]` holds, as
 * bits, every seat total that exactly `n` tables of the sizes from `i` on can reach. That keeps a room of any size
 * cheap, also when the party does not fit, where trying every combination would never end.
 */
export function pickTables(free: PickTable[], partySize: number): string[] | null {
  const bySize = new Map<number, PickTable[]>();
  for (const table of free) bySize.set(table.seats, [...(bySize.get(table.seats) ?? []), table]);
  const sizes = [...bySize.keys()].sort((a, b) => a - b);

  // One table is the common case and needs no arithmetic.
  const single = sizes.find((seats) => seats >= partySize);
  if (single !== undefined) return [withSeats(bySize, single).sort(compareTables)[0].id];

  const needed = fewestTables(bySize, sizes, partySize);
  if (needed === null) return null;
  const sums = reachableSums(bySize, sizes, needed);
  let total = partySize;
  while (((sums[0][needed] >> BigInt(total)) & 1n) === 0n) total++;
  return takeTables(bySize, sizes, sums, needed, total);
}

/** The tables of one size. The sizes come from the map's own keys, so the empty answer never shows. */
function withSeats(bySize: Map<number, PickTable[]>, seats: number): PickTable[] {
  return bySize.get(seats) ?? [];
}

/** How many tables the party needs at least, largest first. Null when all of them cannot seat it. */
function fewestTables(bySize: Map<number, PickTable[]>, sizes: number[], partySize: number): number | null {
  let needed = 0;
  let reached = 0;
  for (const seats of [...sizes].reverse()) {
    for (let i = 0; i < withSeats(bySize, seats).length && reached < partySize; i++) {
      reached += seats;
      needed++;
    }
  }
  return reached < partySize ? null : needed;
}

/** `sums[i][n]`: every seat total, as bits, that exactly `n` tables of the sizes from `i` on can reach. */
function reachableSums(bySize: Map<number, PickTable[]>, sizes: number[], needed: number): bigint[][] {
  const sums: bigint[][] = Array.from({ length: sizes.length + 1 }, () => Array<bigint>(needed + 1).fill(0n));
  sums[sizes.length][0] = 1n;
  for (let i = sizes.length - 1; i >= 0; i--) {
    const available = withSeats(bySize, sizes[i]).length;
    for (let n = 0; n <= needed; n++) {
      for (let taken = 0; taken <= Math.min(available, n); taken++) {
        sums[i][n] |= sums[i + 1][n - taken] << BigInt(taken * sizes[i]);
      }
    }
  }
  return sums;
}

/** Walks the sizes from the smallest, taking as many of each as still lets the rest reach `total` exactly. */
function takeTables(bySize: Map<number, PickTable[]>, sizes: number[], sums: bigint[][], needed: number, total: number): string[] {
  const picked: string[] = [];
  let left = needed;
  let rest = total;
  for (let i = 0; i < sizes.length && left > 0; i++) {
    const tables = withSeats(bySize, sizes[i]).sort(compareTables);
    let take = Math.min(tables.length, left);
    while (take * sizes[i] > rest || ((sums[i + 1][left - take] >> BigInt(rest - take * sizes[i])) & 1n) === 0n) take--;
    picked.push(...tables.slice(0, take).map((table) => table.id));
    left -= take;
    rest -= take * sizes[i];
  }
  return picked;
}
