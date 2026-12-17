import { describe, expect, it } from "vitest";
import type { Table } from "@/lib/api";
import { roomOfDay, tablesToChoose } from "./day-room";

const table = (id: string, extra = false): Table => ({ id, name: id, seats: 4, zone: "", shape: "round", posX: 10, posY: 20, rotation: 0, ...(extra ? { layoutOnly: true as const } : {}) });
const changes = { closed: [] as string[], extra: [] as string[], joins: [], moved: [] as { id: string; x: number; y: number; rotation: number }[] };

describe("roomOfDay", () => {
  it("is the normal room, with the extra tables left out of it, when the layout changes nothing", () => {
    const tables = [table("A"), table("X", true)];
    expect(roomOfDay(tables, changes)).toEqual(tables);
  });

  it("leaves out a closed table", () => {
    expect(roomOfDay([table("A"), table("B")], { ...changes, closed: ["A"] }).map((one) => one.id)).toEqual(["B"]);
  });

  it("brings in an extra table the layout puts out, as a table of the room", () => {
    const [, extra] = roomOfDay([table("A"), table("X", true), table("Y", true)], { ...changes, extra: ["X"] });
    expect(extra?.id).toBe("X");
    expect(extra?.layoutOnly).toBeUndefined();
  });

  it("keeps an extra table the layout does not put out as an extra table", () => {
    expect(roomOfDay([table("Y", true)], changes)[0]?.layoutOnly).toBe(true);
  });

  it("puts a moved table where the layout puts it", () => {
    const [moved] = roomOfDay([table("A")], { ...changes, moved: [{ id: "A", x: 300, y: 40, rotation: 90 }] });
    expect([moved?.posX, moved?.posY, moved?.rotation]).toEqual([300, 40, 90]);
  });
});

describe("tablesToChoose", () => {
  const all = [table("A"), table("B"), table("X", true), table("Y", true)];
  const day = roomOfDay(all, { ...changes, closed: ["A"], extra: ["X"] });

  it("offers the tables of the day's room: not a closed one, not an extra one that is put away", () => {
    expect(tablesToChoose(all, day, []).map((one) => one.id)).toEqual(["B", "X"]);
  });

  it("still offers the table a party has, closed or put away as it may be", () => {
    expect(tablesToChoose(all, day, ["A", "Y"]).map((one) => one.id)).toEqual(["A", "B", "X", "Y"]);
  });
});
