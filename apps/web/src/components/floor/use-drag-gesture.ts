import { useCallback, useRef, useState, type RefObject } from "react";
import { nodeKey, type NodeKind, type Point } from "./canvas-model";
import { snap } from "./geometry";

/** A table or a piece where it stands when a drag starts. */
export interface DragNode {
  kind: NodeKind;
  id: string;
  x: number;
  y: number;
}

// `last` is the latest position of the gesture. It is saved from here when the pointer lifts, because the state that
// draws it can still be one move behind at that moment.
type DragTarget = {
  kind: NodeKind;
  id: string;
  pointerId: number;
  node: Element;
  offsetX: number;
  offsetY: number;
  scale: number;
  /** Where the node stood when it was taken. A press that never leaves it is a tap, not a drag. */
  from: Point;
  last?: Point;
};

/** Whether the gesture that just ended moved its node, which the click after it asks once: that click is not a tap. */
function useAskedOnce() {
  const value = useRef(false);
  const ask = useCallback(() => {
    const was = value.current;
    value.current = false;
    return was;
  }, []);
  const set = (next: boolean) => {
    value.current = next;
  };
  return { ask, set };
}

/** A node taken at the pointer, with where the pointer is on it and where it stands. */
function grab(e: React.PointerEvent, node: DragNode, scale: number, rect: DOMRect): DragTarget {
  return {
    kind: node.kind,
    id: node.id,
    pointerId: e.pointerId,
    node: e.currentTarget,
    offsetX: (e.clientX - rect.left) / scale - node.x,
    offsetY: (e.clientY - rect.top) / scale - node.y,
    scale,
    from: { x: node.x, y: node.y },
  };
}

/**
 * Moves a table or a piece with the pointer, on the grid. The place shown during the drag is dropped when it ends:
 * from then on the plan is drawn from what its owner passes, so a move that is undone or discarded there does not
 * stay on the screen.
 */
export function useDragGesture(
  canvasRef: RefObject<HTMLDivElement | null>,
  onDrop: (kind: NodeKind, id: string, pos: Point) => void,
) {
  const [overrides, setOverrides] = useState<Record<string, Point>>({});
  const dragRef = useRef<DragTarget | null>(null);
  const moved = useAskedOnce();

  const posOf = (kind: NodeKind, id: string, x: number, y: number) => overrides[nodeKey(kind, id)] ?? { x, y };

  /** Takes hold of the node under the pointer; false when the plan is not on the page to measure against. */
  function start(e: React.PointerEvent, node: DragNode, scale: number): boolean {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return false;
    dragRef.current = grab(e, node, scale, rect);
    moved.set(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    return true;
  }

  function move(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.max(0, snap((e.clientX - rect.left) / drag.scale - drag.offsetX));
    const y = Math.max(0, snap((e.clientY - rect.top) / drag.scale - drag.offsetY));
    if (!drag.last && x === drag.from.x && y === drag.from.y) return;
    drag.last = { x, y };
    setOverrides((prev) => ({ ...prev, [nodeKey(drag.kind, drag.id)]: { x, y } }));
  }

  /** The pointer lifted: the node stays where it was let go. */
  function drop() {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    moved.set(drag.last !== undefined);
    if (drag.last) onDrop(drag.kind, drag.id, drag.last);
    setOverrides({});
  }

  /** The node goes back to where it was. */
  const cancel = useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setOverrides({});
    if (drag.node.hasPointerCapture?.(drag.pointerId)) drag.node.releasePointerCapture(drag.pointerId);
  }, []);

  const active = useCallback(() => dragRef.current !== null, []);

  return { posOf, start, move, drop, cancel, active, consumeMoved: moved.ask };
}
