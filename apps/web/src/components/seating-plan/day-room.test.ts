import { describe, expect, it } from "vitest";
import type { Table } from "@/lib/api";
import { roomAt, roomWith, tablesOverDay, tablesToChoose } from "./day-room";

const table = (id: string, extra = false): Table => ({ id, name: id, seats: 4, zone: "", shape: "round", posX: 10, posY: 20, rotation: 0, ...(extra ? { layoutOnly: true as const } : {}) });
const changes = { closed: [] as string[], extra: [] as string[], joins: [], moved: [] as { id: string; x: number; y: number; rotation: number }[] };

describe("roomWith", () => {
  it("is the normal room, with the extra tables left out of it, when the layout changes nothing", () => {
    const tables = [table("A"), table("X", true)];
    expect(roomWith(tables, changes)).toEqual(tables);
  });

  it("leaves out a closed table", () => {
    expect(roomWith([table("A"), table("B")], { ...changes, closed: ["A"] }).map((one) => one.id)).toEqual(["B"]);
  });

  it("brings in an extra table the layout puts out, as a table of the room", () => {
    const [, extra] = roomWith([table("A"), table("X", true), table("Y", true)], { ...changes, extra: ["X"] });
    expect(extra?.id).toBe("X");
    expect(extra?.layoutOnly).toBeUndefined();
  });

  it("keeps an extra table the layout does not put out as an extra table", () => {
    expect(roomWith([table("Y", true)], changes)[0]?.layoutOnly).toBe(true);
  });

  it("puts a moved table where the layout puts it", () => {
    const [moved] = roomWith([table("A")], { ...changes, moved: [{ id: "A", x: 300, y: 40, rotation: 90 }] });
    expect([moved?.posX, moved?.posY, moved?.rotation]).toEqual([300, 40, 90]);
  });
});

describe("tablesToChoose", () => {
  const all = [table("A"), table("B"), table("X", true), table("Y", true)];
  const day = roomWith(all, { ...changes, closed: ["A"], extra: ["X"] });

  it("offers the tables of the day's room: not a closed one, not an extra one that is put away", () => {
    expect(tablesToChoose(all, day, []).map((one) => one.id)).toEqual(["B", "X"]);
  });

  it("still offers the table a party has, closed or put away as it may be", () => {
    expect(tablesToChoose(all, day, ["A", "Y"]).map((one) => one.id)).toEqual(["A", "B", "X", "Y"]);
  });
});

describe("the room over the day", () => {
  const all = [table("A"), table("B"), table("X", true)];
  const rooms = [
    { from: 18 * 60, tables: roomWith(all, changes) },
    { from: 20 * 60, tables: roomWith(all, { ...changes, closed: ["A"], extra: ["X"] }) },
  ];

  it("is at a minute the room that took over last by then, and before the first, the first", () => {
    expect(roomAt(rooms, 19 * 60).map((one) => one.id)).toEqual(["A", "B", "X"]);
    expect(roomAt(rooms, 20 * 60).map((one) => one.id)).toEqual(["B", "X"]);
    expect(roomAt(rooms, 20 * 60)[1]?.layoutOnly).toBeUndefined();
    expect(roomAt(rooms, 12 * 60).map((one) => one.id)).toEqual(["A", "B", "X"]);
    expect(roomAt([], 12 * 60)).toEqual([]);
  });

  it("has every table that is in the room at some time, an extra one as a table of the room where one puts it out", () => {
    const over = tablesOverDay(rooms);
    expect(over.map((one) => one.id)).toEqual(["A", "B", "X"]);
    expect(over.find((one) => one.id === "X")?.layoutOnly).toBeUndefined();
  });
});
