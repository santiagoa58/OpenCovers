import { type RefObject, useState } from "react";
import type { FloorCanvasHandle } from "@/components/floor/canvas-model";
import { freeSpot } from "@/components/floor/geometry";
import type { FloorItem, Table } from "@/lib/api";
import { type LayoutDraft, putOut } from "./layout-draft";
import type { ShownTable } from "./use-layout-tables";

// A table is drawn in a square of this side, whatever its shape.
const TABLE_NODE = 80;

/** An extra table that is new goes where there is room on the part of the plan on the screen. */
function withFreeSpot(saved: Table, area: { x: number; y: number; width: number; height: number }, shown: ShownTable[], items: FloorItem[]): Table {
  const taken = [
    ...shown.map((other) => ({ x: other.posX, y: other.posY, width: TABLE_NODE, height: TABLE_NODE })),
    ...items.map((item) => ({ x: item.posX, y: item.posY, width: item.width, height: item.height })),
  ];
  const spot = freeSpot(area, { width: TABLE_NODE, height: TABLE_NODE }, taken);
  return { ...saved, posX: spot.x, posY: spot.y };
}

/** Adding a table that is only in the room with a layout, or changing one. */
export function useExtraTables(
  draft: LayoutDraft,
  shown: ShownTable[],
  items: FloorItem[],
  canvas: RefObject<FloorCanvasHandle | null>,
  commit: (next: LayoutDraft) => void,
  onAdded: (id: string) => void,
) {
  const [extraForm, setExtraForm] = useState<{ table?: Table } | null>(null);

  function saveExtra(saved: Table) {
    const editing = extraForm?.table;
    setExtraForm(null);
    if (editing) {
      commit({ ...draft, extras: draft.extras.map((extra) => (extra.id === saved.id ? saved : extra)) });
      return;
    }
    const known = draft.extras.some((extra) => extra.id === saved.id);
    const added = known ? saved : withFreeSpot(saved, canvas.current?.visibleArea() ?? { x: 0, y: 0, width: 480, height: 480 }, shown, items);
    commit(putOut(draft, added));
    onAdded(added.id);
  }

  return { extraForm, setExtraForm, saveExtra };
}
