import { type RefObject, useRef, useState } from "react";
import { type FloorCanvasHandle, nodeKey } from "@/components/floor/canvas-model";
import { type LayoutDraft, unitOf } from "./layout-draft";
import type { ShownTable } from "./use-layout-tables";

/** What the picked tables are: the ones that are still there, the units they form, and what can be done with them. */
function readPicked(draft: LayoutDraft, shown: ShownTable[], picked: string[]) {
  const byId = new Map(shown.map((table) => [table.id, table]));
  const chosen = picked.filter((id) => byId.has(id));
  // The last one tapped is the one that moves.
  const last = chosen.at(-1);
  const table = last ? byId.get(last) : undefined;
  const units = [...new Map(chosen.map((id) => [unitOf(draft, id)[0], unitOf(draft, id)])).values()];
  const single = units.length === 1 ? table : undefined;
  return {
    byId,
    chosen,
    last,
    table,
    units,
    single,
    isExtra: single !== undefined && draft.changes.extra.includes(single.id),
    closed: chosen.filter((id) => byId.get(id)?.closed),
    closable: chosen.filter((id) => !byId.get(id)?.closed && !draft.changes.extra.includes(id)),
  };
}

/** Tables are picked with a tap, several at once or a whole area. */
export function useTablePicking(draft: LayoutDraft, shown: ShownTable[], canvas: RefObject<FloorCanvasHandle | null>) {
  const [picked, setPicked] = useState<string[]>([]);
  // What was picked has been dealt with: it stays marked, and the next tap starts again.
  const settled = useRef(false);
  const read = readPicked(draft, shown, picked);
  const { chosen } = read;

  function pick(id: string) {
    const unit = unitOf(draft, id);
    if (settled.current) setPicked(unit);
    else if (chosen.includes(id)) setPicked(chosen.filter((other) => !unit.includes(other)));
    else setPicked([...chosen, ...unit.filter((other) => other !== id), id]);
    settled.current = false;
  }

  function pickArea(zone: string) {
    const ids = shown.filter((other) => other.zone === zone).flatMap((other) => unitOf(draft, other.id));
    setPicked([...new Set(ids)]);
    settled.current = false;
    canvas.current?.reveal(nodeKey("table", ids[0]));
  }

  return {
    ...read,
    zones: [...new Set(shown.map(({ zone }) => zone).filter(Boolean))],
    pick,
    pickArea,
    selectOnly: (id: string) => setPicked([id]),
    /** What was picked has been dealt with. */
    markSettled: () => {
      settled.current = true;
    },
  };
}

export type TablePicking = ReturnType<typeof useTablePicking>;
