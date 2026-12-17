import { type RefObject, useEffect, useMemo, useRef } from "react";
import { type FloorCanvasHandle, nodeKey } from "@/components/floor/floor-canvas";
import { GRID_SNAP } from "@/components/floor/geometry";
import { useFloorItems } from "@/hooks/use-floor-items";
import { useTables } from "@/hooks/use-tables";
import type { Table } from "@/lib/api";
import { tablesIn } from "@/lib/layouts";
import { type LayoutDraft, moveTable } from "./layout-draft";

export type ShownTable = ReturnType<typeof tablesIn>[number];

/** The tables of the normal plan, and the room as the draft has it. */
export function useLayoutRoom(venueId: string, draft: LayoutDraft) {
  const tablesQuery = useTables(venueId);
  const items = useFloorItems(venueId).data?.items ?? [];
  const normal = useMemo(() => (tablesQuery.data?.tables ?? []).filter((table) => !table.layoutOnly), [tablesQuery.data]);
  const shown = useMemo(() => tablesIn(draft.changes, normal, draft.extras), [draft, normal]);
  return { tablesQuery, items, normal, shown };
}

/** A new table may be outside the part of the plan on the screen: it is brought into view once the plan has drawn it. */
export function useReveal(canvas: RefObject<FloorCanvasHandle | null>, shown: ShownTable[]) {
  const reveal = useRef<string | null>(null);
  useEffect(() => {
    const id = reveal.current;
    if (!id || !shown.some((table) => table.id === id)) return;
    canvas.current?.reveal(nodeKey("table", id));
    reveal.current = null;
  }, [shown, canvas]);
  return reveal;
}

/** Moving and turning a table. A table that is back where the normal plan has it is not moved. */
export function usePlaceTables(draft: LayoutDraft, normal: Table[], byId: Map<string, ShownTable>, commit: (next: LayoutDraft, step?: string | null) => void) {
  function place(id: string, to: { x?: number; y?: number; rotation?: number }, step: string | null = null) {
    const now = byId.get(id);
    const home = draft.changes.extra.includes(id) ? draft.extras.find((extra) => extra.id === id) : normal.find((other) => other.id === id);
    if (now && home) commit(moveTable(draft, home, { x: now.posX, y: now.posY, rotation: now.rotation, ...to }), step);
  }
  const nudge = (table: Table | undefined, x: number, y: number) =>
    table && place(table.id, { x: Math.max(0, table.posX + x * GRID_SNAP), y: Math.max(0, table.posY + y * GRID_SNAP) }, `nudge ${table.id}`);
  return { place, nudge };
}
