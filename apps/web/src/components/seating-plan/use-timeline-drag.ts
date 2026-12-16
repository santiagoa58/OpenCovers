import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { PlanRow } from "@/lib/seating-draft";

/** A mouse drags as soon as it moves this far; a finger has to rest first, because moving it scrolls. */
const DRAG_PX = 6;
const HOLD_MS = 350;

export interface Drag {
  row: PlanRow;
  /** The table the block was picked up from, "" for the parties without one. */
  from: string;
  pointer: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  active: boolean;
}

const tableUnder = (event: ReactPointerEvent) =>
  document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-plan-table]")?.dataset.planTable ?? null;

/** What is being dragged, and the places the handlers need to read it from. */
function useDragState() {
  const scroller = useRef<HTMLElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const live = useRef<Drag | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The click the browser sends after a drop is part of the drag, not a tap on the party.
  const dropped = useRef(false);

  const show = (next: Drag | null) => {
    live.current = next;
    setDrag(next);
    if (!next) setOver(null);
  };
  useEffect(() => {
    const element = scroller.current;
    // Only a listener that is not passive can keep the page still under a finger that carries a block.
    const still = (event: TouchEvent) => {
      if (live.current?.active) event.preventDefault();
    };
    element?.addEventListener("touchmove", still, { passive: false });
    return () => {
      element?.removeEventListener("touchmove", still);
      if (hold.current) clearTimeout(hold.current);
    };
  }, []);
  return { scroller, drag, over, setOver, live, hold, dropped, show };
}

type DragState = ReturnType<typeof useDragState>;

function pickUp(state: DragState, event: ReactPointerEvent<HTMLButtonElement>, row: PlanRow, from: string) {
  const { live, hold, show } = state;
  const start: Drag = {
    row,
    from,
    pointer: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    dx: 0,
    dy: 0,
    active: false,
  };
  live.current = start;
  if (event.pointerType !== "touch") return;
  const block = event.currentTarget;
  hold.current = setTimeout(() => {
    if (live.current !== start) return;
    block.setPointerCapture(start.pointer);
    show({ ...start, active: true });
  }, HOLD_MS);
}

function letGo({ hold, show }: DragState) {
  if (hold.current) clearTimeout(hold.current);
  show(null);
}

function carry(state: DragState, event: ReactPointerEvent<HTMLButtonElement>) {
  const now = state.live.current;
  if (!now || now.pointer !== event.pointerId) return;
  const dx = event.clientX - now.x;
  const dy = event.clientY - now.y;
  if (!now.active) {
    if (Math.hypot(dx, dy) < DRAG_PX) return;
    if (event.pointerType === "touch") {
      // The finger moved before it rested: it scrolls.
      letGo(state);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  state.show({ ...now, dx, dy, active: true });
  state.setOver(tableUnder(event));
}

function drop(state: DragState, event: ReactPointerEvent<HTMLButtonElement>, onMove: (row: PlanRow, from: string, to: string) => void) {
  const now = state.live.current;
  const to = now?.active ? tableUnder(event) : null;
  letGo(state);
  if (!now?.active) return;
  state.dropped.current = true;
  // A party that is already at its table cannot be left without one.
  if (to !== null && to !== now.from && !(to === "" && now.row.seated)) onMove(now.row, now.from, to);
}

/** Picking a block up with a mouse or a finger and putting it down on another line of the timeline. */
export function useTimelineDrag(disabled: boolean, onMove: (row: PlanRow, from: string, to: string) => void) {
  const state = useDragState();
  return {
    scroller: state.scroller,
    drag: state.drag,
    over: state.over,
    live: state.live,
    dropped: state.dropped,
    pickUp: (event: ReactPointerEvent<HTMLButtonElement>, row: PlanRow, from: string) => {
      state.dropped.current = false;
      if (!disabled && event.button === 0) pickUp(state, event, row, from);
    },
    carry: (event: ReactPointerEvent<HTMLButtonElement>) => carry(state, event),
    letGo: () => letGo(state),
    drop: (event: ReactPointerEvent<HTMLButtonElement>) => drop(state, event, onMove),
  };
}

export type TimelineDrag = ReturnType<typeof useTimelineDrag>;
