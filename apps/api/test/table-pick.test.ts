import { describe, expect, it } from "vitest";
import { type JoinTable, joinTables, pickTables } from "../src/lib/table-pick";
import { boxOf } from "../src/lib/table-places";

/** A round table for four, drawn at (x, y) in an area. */
const at = (id: string, x: number, y: number, zone = "Main", seats = 4): JoinTable => ({
  id,
  name: id.toUpperCase(),
  seats,
  zone,
  boxes: [boxOf({ x, y, shape: "round", seats, rotation: 0 })],
});

describe("pickTables: a party gets one table by itself", () => {
  it("takes the smallest table that seats the party, then the first by name as people count", () => {
    const free = ["T10", "T2", "T1"].map((name, i) => ({ id: name.toLowerCase(), name, seats: [4, 2, 6][i] }));
    expect(pickTables(free, 2)).toEqual(["t2"]);
    expect(pickTables(free, 3)).toEqual(["t10"]);
    expect(pickTables(free, 5)).toEqual(["t1"]);
    const twins = ["T10", "T2", "T1"].map((name) => ({ id: name.toLowerCase(), name, seats: 2 }));
    expect(pickTables(twins, 2)).toEqual(["t1"]);
  });

  it("never joins tables: a party no single table seats gets none", () => {
    const free = [{ id: "a", name: "A", seats: 4 }, { id: "b", name: "B", seats: 4 }];
    expect(pickTables(free, 6)).toBeNull();
  });
});

describe("joinTables: tables pushed together, offered for a party no table seats", () => {
  it("joins only tables of one area that stand next to each other", () => {
    // A1 and A2 stand side by side in Main; A9 is across the room; P1 is on the patio right next to A2.
    const room = [at("a1", 0, 0), at("a2", 70, 0), at("a9", 600, 0), at("p1", 140, 0, "Patio")];
    expect(joinTables(room, 8)).toEqual(["a1", "a2"]);
    expect(joinTables([room[0], room[2], room[3]], 8)).toBeNull();
  });

  it("keeps two tables apart when another stands between them, also a taken one", () => {
    const a = at("a1", 0, 0);
    const middle = at("a2", 60, 0);
    const c = at("a3", 120, 0);
    expect(joinTables([a, c], 8, [a, middle, c].flatMap((t) => t.boxes ?? []))).toBeNull();
    expect(joinTables([a, middle, c], 12)).toEqual(["a1", "a2", "a3"]);
  });

  it("takes the fewest tables, then the fewest spare seats", () => {
    const room = [at("a1", 0, 0, "Main", 6), at("a2", 70, 0, "Main", 4), at("a3", 140, 0, "Main", 2), at("a4", 210, 0, "Main", 2)];
    expect(joinTables(room, 7)).toEqual(["a1", "a2"]);
    expect(joinTables(room, 5)).toEqual(["a2", "a3"]);
  });

  it("joins tables that were never placed when they are of one area", () => {
    const free = [at("a1", 0, 0), at("a2", 0, 0), at("p1", 0, 0, "Patio")];
    expect(joinTables(free, 8)).toEqual(["a1", "a2"]);
  });

  it("answers at once for a large room that cannot seat the party", () => {
    const free = Array.from({ length: 120 }, (_, i) => at(`t${i}`, (i % 12) * 70, Math.floor(i / 12) * 70, "Main", 2));
    const started = performance.now();
    expect(joinTables(free, 1000)).toBeNull();
    expect(joinTables(free, 6)).toHaveLength(3);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
