import { describe, expect, it } from "vitest";
import { chairPositions, GRID_SNAP, shapeOf, snap, tableSize, textRoom, withoutCovered } from "./geometry";

describe("floor geometry", () => {
  it("keeps layout changes aligned with the existing grid", () => {
    expect(GRID_SNAP).toBe(8);
    expect(snap(11)).toBe(8);
    expect(snap(13)).toBe(16);
  });

  it("normalizes historical rectangular shapes", () => {
    expect(shapeOf("rect")).toBe("rectangle");
    expect(shapeOf(undefined)).toBe("round");
  });

  it("places exactly one chair per seat on supported shapes", () => {
    for (const shape of ["round", "square", "oval", "long", "rectangle"]) {
      const dimensions = tableSize(shape, 6);
      const positions = chairPositions(shape, 6, dimensions);
      expect(positions).toHaveLength(6);
      expect(positions.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
    }
  });

  it("keeps text within finite table space", () => {
    expect(textRoom("round", tableSize("round", 4), 0, 2)).toBeGreaterThan(0);
  });
});

describe("withoutCovered", () => {
  const at = (id: string, posX: number, extra: { closed?: boolean; occupied?: boolean } = {}) => ({ id, posX, posY: 0, ...extra });

  it("leaves out a closed table that another table stands on, and keeps the rest", () => {
    const tables = [at("a", 0, { closed: true }), at("b", 20), at("c", 300, { closed: true }), at("d", 130, { closed: true })];
    // `a` is under `b`: they stand on the same place. `d` is beside `b`, not under it, and `c` has nobody on it.
    expect(withoutCovered(tables).map((table) => table.id)).toEqual(["b", "c", "d"]);
  });

  it("keeps two closed tables that overlap, and a table that a party holds", () => {
    const tables = [at("a", 0, { closed: true }), at("b", 10, { closed: true }), at("c", 300, { closed: true, occupied: true }), at("d", 310)];
    expect(withoutCovered(tables).map((table) => table.id)).toEqual(["a", "b", "c", "d"]);
  });
});
