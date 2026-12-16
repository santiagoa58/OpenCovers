export interface PickTable {
  id: string;
  seats: number;
  name?: string;
}

const collator = new Intl.Collator("en", { numeric: true });

/** The fixed order of two tables that are equal in every other way: by name as people count ("T2" before "T10"), then by id. */
export function compareTables(a: PickTable, b: PickTable): number {
  return collator.compare(a.name ?? "", b.name ?? "") || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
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
  if (single !== undefined) return [bySize.get(single)!.sort(compareTables)[0].id];

  let needed = 0;
  let reached = 0;
  for (const seats of [...sizes].reverse()) {
    for (let i = 0; i < bySize.get(seats)!.length && reached < partySize; i++) {
      reached += seats;
      needed++;
    }
  }
  if (reached < partySize) return null;

  const sums: bigint[][] = Array.from({ length: sizes.length + 1 }, () => Array<bigint>(needed + 1).fill(0n));
  sums[sizes.length][0] = 1n;
  for (let i = sizes.length - 1; i >= 0; i--) {
    const available = bySize.get(sizes[i])!.length;
    for (let n = 0; n <= needed; n++) {
      for (let taken = 0; taken <= Math.min(available, n); taken++) {
        sums[i][n] |= sums[i + 1][n - taken] << BigInt(taken * sizes[i]);
      }
    }
  }
  let total = partySize;
  while (((sums[0][needed] >> BigInt(total)) & 1n) === 0n) total++;

  const picked: string[] = [];
  let left = needed;
  for (let i = 0; i < sizes.length && left > 0; i++) {
    const tables = bySize.get(sizes[i])!.sort(compareTables);
    let take = Math.min(tables.length, left);
    while (take * sizes[i] > total || ((sums[i + 1][left - take] >> BigInt(total - take * sizes[i])) & 1n) === 0n) take--;
    picked.push(...tables.slice(0, take).map((table) => table.id));
    left -= take;
    total -= take * sizes[i];
  }
  return picked;
}
