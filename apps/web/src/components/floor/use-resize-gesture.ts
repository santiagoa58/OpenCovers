import { useCallback, useRef, useState } from "react";
import type { CanvasItem, Size } from "./canvas-model";
import { GRID_SNAP, snap } from "./geometry";

// `last` is the latest size of the gesture. It is saved from here when the pointer lifts, because the state that
// draws it can still be one move behind at that moment.
type ResizeTarget = {
  id: string;
  pointerId: number;
  node: Element;
  startX: number;
  startY: number;
  startW: number;
  startH: number;
  scale: number;
  last?: Size;
};

/** Resizes a piece by its corner handle, on the grid. The size shown during the gesture is dropped when it ends. */
export function useResizeGesture(onResize: (id: string, size: Size) => void) {
  const [overrides, setOverrides] = useState<Record<string, Size>>({});
  const resizeRef = useRef<ResizeTarget | null>(null);

  const sizeOf = (id: string, w: number, h: number) => overrides[id] ?? { w, h };

  function start(e: React.PointerEvent, item: CanvasItem, scale: number) {
    resizeRef.current = {
      id: item.id,
      pointerId: e.pointerId,
      node: e.currentTarget,
      startX: e.clientX,
      startY: e.clientY,
      startW: item.width,
      startH: item.height,
      scale,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function move(e: React.PointerEvent) {
    const r = resizeRef.current;
    if (!r) return;
    const w = Math.max(GRID_SNAP, snap(r.startW + (e.clientX - r.startX) / r.scale));
    const h = Math.max(GRID_SNAP, snap(r.startH + (e.clientY - r.startY) / r.scale));
    r.last = { w, h };
    setOverrides((prev) => ({ ...prev, [r.id]: { w, h } }));
  }

  /** The pointer lifted: the piece keeps the size it was let go at. */
  function drop() {
    const r = resizeRef.current;
    if (!r) return;
    resizeRef.current = null;
    if (r.last) onResize(r.id, r.last);
    setOverrides({});
  }

  /** The piece goes back to the size it had. */
  const cancel = useCallback(() => {
    const r = resizeRef.current;
    if (!r) return;
    resizeRef.current = null;
    setOverrides({});
    if (r.node.hasPointerCapture?.(r.pointerId)) r.node.releasePointerCapture(r.pointerId);
  }, []);

  const active = useCallback(() => resizeRef.current !== null, []);

  return { sizeOf, start, move, drop, cancel, active };
}
