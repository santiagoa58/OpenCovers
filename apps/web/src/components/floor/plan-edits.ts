import type { NodeKind, NodeLayout, Point } from "./canvas-model";
import { GRID_SNAP, snap } from "./geometry";

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/**
 * One step on the grid with an arrow key, five with Shift, for a table or a piece that has the focus. Null when the
 * key is not such a step or the node cannot go further; a step key is kept from the page either way.
 */
export function arrowStep(e: React.KeyboardEvent, x: number, y: number): Point | null {
  const arrow = ARROWS[e.key];
  if (!arrow || e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return null;
  e.preventDefault();
  const by = (e.shiftKey ? 5 : 1) * GRID_SNAP;
  const next = { x: Math.max(0, snap(x + arrow[0] * by)), y: Math.max(0, snap(y + arrow[1] * by)) };
  if (next.x === x && next.y === y) return null;
  return next;
}

/** A quarter turn to the right. */
export const nextRotation = (rotation: number) => (rotation + 90) % 360;

type TableUpdate = (tableId: string, layout: { x?: number; y?: number; rotation?: number }, keys?: boolean) => void;
type ItemUpdate = (itemId: string, layout: NodeLayout, keys?: boolean) => void;

/**
 * Sends a change of a table or a piece to the owner of the plan. `keys` is said only for a step with the arrow keys,
 * so the editor can count a run of them as one change.
 */
export function layoutSender(onTableUpdate?: TableUpdate, onItemUpdate?: ItemUpdate) {
  return (kind: NodeKind, id: string, layout: NodeLayout, keys?: boolean) => {
    const send = kind === "table" ? onTableUpdate : onItemUpdate;
    if (keys) send?.(id, layout, true);
    else send?.(id, layout);
  };
}
