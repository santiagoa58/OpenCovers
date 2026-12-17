import { describe, expect, it } from "vitest";
import type { Table } from "@/lib/api";
import { NO_CHANGES } from "@/lib/layouts";
import { moveExtra } from "./layout-draft";

const extra = { id: "e1", name: "E1", seats: 4, zone: "", shape: "round", posX: 60, posY: 60, rotation: 0, layoutOnly: true } as Table;

describe("moveExtra", () => {
  it("puts the extra table itself somewhere else and records no move of the layout", () => {
    const draft = { changes: { ...NO_CHANGES, extra: ["e1"], moved: [{ id: "e1", x: 1, y: 1, rotation: 0 }] }, extras: [extra] };
    const next = moveExtra(draft, "e1", { x: 200, y: 120, rotation: 90 });
    expect(next.extras).toEqual([{ ...extra, posX: 200, posY: 120, rotation: 90 }]);
    expect(next.changes.moved).toEqual([]);
  });
});
