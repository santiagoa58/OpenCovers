import { describe, expect, it } from "vitest";
import { pickTables, type PickTable } from "../src/lib/table-pick";
import { must } from "./must";

/** Every combination, the plain way: the answer the picker has to agree with. */
function bruteForce(free: PickTable[], size: number): { tables: number; seats: number } | null {
  let best: { tables: number; seats: number } | null = null;
  for (let mask = 1; mask < 1 << free.length; mask++) {
    const chosen = free.filter((_, i) => mask & (1 << i));
    const seats = chosen.reduce((sum, t) => sum + t.seats, 0);
    if (seats < size) continue;
    if (!best || chosen.length < best.tables || (chosen.length === best.tables && seats < best.seats)) {
      best = { tables: chosen.length, seats };
    }
  }
  return best;
}

/** Repeatable "random" numbers, so a failure can be run again. */
function sequence(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * below);
  };
}

describe("pickTables", () => {
  it("takes the fewest tables and then the fewest spare seats, as trying every combination would", () => {
    const next = sequence(7);
    for (let round = 0; round < 400; round++) {
      const free = Array.from({ length: next(9) }, (_, i) => ({ id: `t${i}`, name: `T${i}`, seats: 1 + next(8) }));
      const size = 1 + next(30);
      const picked = pickTables(free, size);
      const seats = picked?.map((id) => must(free.find((t) => t.id === id)).seats) ?? null;
      expect(seats && { tables: seats.length, seats: seats.reduce((a, b) => a + b, 0) }, JSON.stringify({ free, size })).toEqual(bruteForce(free, size));
      expect(new Set(picked ?? []).size).toBe(picked?.length ?? 0);
    }
  });

  it("gives the same answer whatever the order of the tables, and counts names as people do", () => {
    const free = ["T10", "T2", "T1", "T3"].map((name) => ({ id: name.toLowerCase(), name, seats: 2 }));
    expect(pickTables(free, 2)).toEqual(["t1"]);
    expect(pickTables([...free].reverse(), 4)).toEqual(["t1", "t2"]);
  });

  it("answers at once for a large room that cannot seat the party", () => {
    const free = Array.from({ length: 200 }, (_, i) => ({ id: String(i), name: `T${i}`, seats: 2 + (i % 5) }));
    const started = performance.now();
    expect(pickTables(free, 5000)).toBeNull();
    expect(pickTables(free, 700)).not.toBeNull();
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
