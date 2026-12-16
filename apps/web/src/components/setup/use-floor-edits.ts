import type { Dispatch, RefObject, SetStateAction } from "react";
import { nodeKey, type FloorCanvasHandle } from "@/components/floor/canvas-model";
import { freeSpot, type PlanRect } from "@/components/floor/geometry";
import type { FloorItem, Table } from "@/lib/api";
import { FLOOR_ITEM_TYPES } from "@/lib/floor-item-types";
import {
  isNewPiece,
  newPieceKey,
  placeOfPiece,
  placeOfTable,
  pruneDraft,
  useFloorDraftStore,
  without,
  type applyDraft,
  type LayoutDraft,
  type PiecePlace,
  type Place,
} from "./floor-draft";
import type { SaveFailure } from "./floor-arrange-status";

// A table is drawn in a square of this side, whatever its shape.
const TABLE_NODE = 80;
// Where a new piece goes when the plan cannot say what part of it is on the screen.
const DEFAULT_VIEW: PlanRect = { x: 0, y: 0, width: 480, height: 480 };

interface Plan {
  tables: Table[] | undefined;
  items: FloorItem[] | undefined;
  draft: LayoutDraft;
  shown: ReturnType<typeof applyDraft>;
}

/** The ways of changing the draft: moving a table or a piece, taking a piece away, and adding one. */
export function useFloorEdits({ venueId, plan, canvasRef, barRef, revealRef, setSelected, setFailure }: {
  venueId: string;
  plan: Plan;
  canvasRef: RefObject<FloorCanvasHandle | null>;
  barRef: RefObject<HTMLDivElement | null>;
  /** The piece to bring into view once the plan has drawn it. */
  revealRef: RefObject<string | null>;
  setSelected: Dispatch<SetStateAction<string | null>>;
  setFailure: (failure: SaveFailure | null) => void;
}) {
  const { tables, items, draft, shown } = plan;

  const commit = (next: LayoutDraft, step: string | null = null) => {
    if (!tables || !items) return;
    setFailure(null);
    useFloorDraftStore.getState().change(venueId, pruneDraft(next, tables, items), step);
  };

  const moveTable = (tableId: string, layout: Partial<Place>, keys?: boolean) => {
    const saved = tables?.find((table) => table.id === tableId);
    if (!saved) return;
    const place = { ...(draft.tables[tableId] ?? placeOfTable(saved)), ...layout };
    commit({ ...draft, tables: { ...draft.tables, [tableId]: place } }, keys ? nodeKey("table", tableId) : null);
  };

  const movePiece = (itemId: string, layout: Partial<PiecePlace>, keys?: boolean) => {
    const step = keys ? nodeKey("item", itemId) : null;
    if (isNewPiece(itemId)) {
      commit({ ...draft, added: draft.added.map((piece) => (piece.key === itemId ? { ...piece, ...layout } : piece)) }, step);
      return;
    }
    const saved = items?.find((item) => item.id === itemId);
    if (!saved) return;
    const place = { ...(draft.pieces[itemId] ?? placeOfPiece(saved)), ...layout };
    commit({ ...draft, pieces: { ...draft.pieces, [itemId]: place } }, step);
  };

  const removePiece = (itemId: string) => {
    setSelected(null);
    if (isNewPiece(itemId)) commit({ ...draft, added: draft.added.filter((piece) => piece.key !== itemId) });
    else commit({ ...draft, pieces: without(draft.pieces, itemId), removed: [...draft.removed, itemId] });
  };

  const addPiece = (type: string) => {
    const config = FLOOR_ITEM_TYPES[type];
    if (!config) return;
    const size = { width: config.width, height: config.height };
    const view = canvasRef.current?.visibleArea(barRef.current?.getBoundingClientRect().top) ?? DEFAULT_VIEW;
    const taken = [
      ...shown.tables.map((table) => ({ x: table.posX, y: table.posY, width: TABLE_NODE, height: TABLE_NODE })),
      ...shown.items.map((item) => ({ x: item.posX, y: item.posY, width: item.width, height: item.height })),
    ];
    const key = newPieceKey();
    commit({ ...draft, added: [...draft.added, { key, type, label: config.label, ...freeSpot(view, size, taken), rotation: 0, ...size }] });
    revealRef.current = nodeKey("item", key);
    setSelected(nodeKey("item", key));
  };

  return { moveTable, movePiece, removePiece, addPiece };
}
