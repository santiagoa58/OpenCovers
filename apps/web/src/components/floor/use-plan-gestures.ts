import { useCallback, useEffect, useState, type RefObject } from "react";
import { nodeKey, type CanvasItem, type NodeKind, type NodeLayout } from "./canvas-model";
import { useDragGesture, type DragNode } from "./use-drag-gesture";
import { useResizeGesture } from "./use-resize-gesture";

/** The pointer handlers that move a node, or resize a piece, with the pointer. */
export interface PointerHandlers {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
}

/**
 * Dragging tables and pieces and resizing pieces while the plan is arranged. What is held is drawn lifted off the
 * floor, and the scale stays put meanwhile, so the plan does not shrink or grow under the finger.
 */
export function usePlanGestures({
  arranging,
  draggable,
  canvasRef,
  select,
  sendLayout,
}: {
  arranging: boolean;
  /** Tables can be dragged: while arranging, and on a plan where a tap picks a table and a drag moves it. */
  draggable: boolean;
  canvasRef: RefObject<HTMLDivElement | null>;
  select: (key: string | null) => void;
  sendLayout: (kind: NodeKind, id: string, layout: NodeLayout) => void;
}) {
  const { held, heldScale, hold, letGo } = useHeld();
  const drag = useDragGesture(canvasRef, (kind, id, pos) => sendLayout(kind, id, { x: pos.x, y: pos.y }));
  const resize = useResizeGesture((id, size) => sendLayout("item", id, { width: size.w, height: size.h }));
  const { cancel: cancelDrag, active: dragging } = drag;
  const { cancel: cancelResize, active: resizing } = resize;

  /** The pointer lifted (`commit`) or the gesture was called off. */
  function finish(gesture: { active: () => boolean; drop: () => void; cancel: () => void }, commit: boolean) {
    if (!gesture.active()) return;
    if (commit) gesture.drop();
    else gesture.cancel();
    letGo();
  }

  const cancelAll = useCallback(() => {
    if (!dragging() && !resizing()) return;
    cancelDrag();
    cancelResize();
    letGo();
  }, [dragging, resizing, cancelDrag, cancelResize, letGo]);

  useEscapeToPutBack(held !== null, dragging, resizing, cancelAll);

  // A gesture that was under way when arranging stopped (a save started) is dropped, not sent.
  useEffect(() => {
    if (draggable) return;
    cancelAll();
  }, [draggable, cancelAll]);

  const dragHandlers = (node: DragNode, scale: number): PointerHandlers => ({
    onPointerDown: (e) => {
      if (!(node.kind === "table" ? draggable : arranging) || e.button > 0 || !drag.start(e, node, scale)) return;
      hold(nodeKey(node.kind, node.id), scale);
      // Where a tap picks, the plan's owner says what a drag leaves picked.
      if (arranging) select(nodeKey(node.kind, node.id));
    },
    onPointerMove: drag.move,
    onPointerUp: () => finish(drag, true),
    onPointerCancel: () => finish(drag, false),
  });

  const resizeHandlers = (item: CanvasItem, scale: number): PointerHandlers => ({
    onPointerDown: (e) => {
      if (!arranging || e.button > 0) return;
      // The handle sits inside the element, which would otherwise take the same press as the start of a drag.
      e.stopPropagation();
      resize.start(e, item, scale);
      hold(nodeKey("item", item.id), scale);
    },
    onPointerMove: resize.move,
    onPointerUp: () => finish(resize, true),
    onPointerCancel: () => finish(resize, false),
  });

  return { held, heldScale, consumeDrag: drag.consumeMoved, posOf: drag.posOf, sizeOf: resize.sizeOf, dragHandlers, resizeHandlers };
}

/** What is held now, so it is drawn lifted off the floor, and the scale the plan had when it was taken. */
function useHeld() {
  const [held, setHeld] = useState<string | null>(null);
  const [heldScale, setHeldScale] = useState<number | null>(null);
  const hold = (key: string, scale: number) => {
    setHeldScale(scale);
    setHeld(key);
  };
  const letGo = useCallback(() => {
    setHeld(null);
    setHeldScale(null);
  }, []);
  return { held, heldScale, hold, letGo };
}

// Escape puts back what is being dragged or resized. It does not leave arranging: that is the editor's Cancel.
function useEscapeToPutBack(
  holding: boolean,
  dragging: () => boolean,
  resizing: () => boolean,
  putBack: () => void,
) {
  useEffect(() => {
    if (!holding) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (!dragging() && !resizing())) return;
      e.preventDefault();
      e.stopPropagation();
      putBack();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [holding, dragging, resizing, putBack]);
}
