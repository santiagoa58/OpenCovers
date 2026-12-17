import { describe, expect, it } from "vitest";
import type { Table } from "@/lib/api";
import { hasPlaces, roomPlaces } from "@/lib/room-places";

const table = (id: string, posX: number, posY: number): Table => ({ id, name: id, seats: 4, zone: "", shape: "round", posX, posY, rotation: 90 });

describe("roomPlaces", () => {
  it("keeps the tables where they stand when each has a place of its own", () => {
    const tables = [table("a", 0, 0), table("b", 200, 0)];
    expect(hasPlaces(tables)).toBe(true);
    expect(roomPlaces(tables)).toBe(tables);
  });

  it("lays tables that share a place out as a grid, near to a square, in the order given", () => {
    const tables = [table("a", 0, 0), table("b", 0, 0), table("c", 0, 0), table("d", 0, 0), table("e", 0, 0)];
    expect(hasPlaces(tables)).toBe(false);
    const placed = roomPlaces(tables);
    expect(placed.map((one) => [one.id, one.posX, one.posY])).toEqual([
      ["a", 0, 0],
      ["b", 104, 0],
      ["c", 208, 0],
      ["d", 0, 120],
      ["e", 104, 120],
    ]);
    expect(placed.every((one) => one.rotation === 0)).toBe(true);
  });

  it("lays tables with no place at all out as a grid", () => {
    const unplaced = { id: "a", name: "a", seats: 2, zone: "", shape: "round" } as Table;
    expect(hasPlaces([unplaced])).toBe(false);
    expect(roomPlaces([unplaced])[0]).toMatchObject({ posX: 0, posY: 0 });
  });
});
