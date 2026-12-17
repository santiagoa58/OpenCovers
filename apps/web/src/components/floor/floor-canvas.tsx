import { useEffect, useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { ClockAlertIcon, MaximizeIcon, MinimizeIcon, RotateCwIcon, UsersIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useT, type MessageKey, type Translate } from "@/i18n";
import { useTimeDisplay } from "@/lib/time-format";
import { useTextScale } from "@/lib/text-scale";
import { useUiStore } from "@/stores/ui-store";
import { FloorTableCard } from "./floor-table-card";
import { FloorItemShape } from "./floor-item-shape";
import { FLOOR_ITEM_TYPES } from "@/lib/floor-item-types";
import { guestsText } from "./guests-text";
import { GRID_SNAP as SNAP, snap, shapeOf, tableSize, textRoom, chairPositions, type PlanRect } from "./geometry";

export interface CanvasTable {
  id: string;
  name: string;
  seats: number;
  posX: number;
  posY: number;
  shape?: string;
  rotation?: number;
  occupied?: boolean;
  /** The area of the room the table is in. */
  zone?: string;
  /** Can this table be reserved for the entire configured seating duration? */
  bookable?: boolean;
  reservationId?: string;
  partySize?: number;
  guestName?: string;
  /** What the table is doing: reserved (the party is due or late) or seated. Absent in the editor. */
  state?: "free" | "reserved" | "seated";
  /** Start and end of the shown party's table time, HH:MM. */
  time?: string;
  until?: string;
  /** The seated party has stayed past its table time. */
  overdue?: boolean;
  /** The reserved party is late. */
  late?: boolean;
  /** The next party due at this table. */
  next?: { time: string; guestName: string; partySize: number };
  /** The floor layout closes it: it is drawn, so the room keeps its shape, and nothing can be put there. */
  closed?: boolean;
  /** It is one table with others in the floor layout, with these seats. */
  joined?: { tables: string[]; seats: number };
}

/** Free to give to a party now. */
const open = (table: CanvasTable) => !table.occupied && !table.closed;

/** How a table is painted. The label on the table and its accessible name say the same in words. */
export type TableTone = "free" | "reserved" | "late" | "seated" | "overdue";

export function toneOf(table: CanvasTable): TableTone {
  if (!table.occupied) return "free";
  if (table.state === "seated") return table.overdue ? "overdue" : "seated";
  if (table.state === "reserved") return table.late ? "late" : "reserved";
  // Older callers know only "occupied".
  return "seated";
}

// A table says what it is doing with its whole top, not with an outline: one solid colour per state.
const TONE_TOP: Record<TableTone, string> = {
  free: "border-state-free-edge bg-state-free text-state-free-foreground",
  reserved: "border-state-reserved bg-state-reserved text-white",
  late: "border-state-late bg-state-late text-state-late-foreground",
  seated: "border-state-seated bg-state-seated text-white",
  overdue: "border-state-over bg-state-over text-white",
};
const TONE_CHAIR: Record<TableTone, string> = {
  free: "border-state-free-edge bg-state-free",
  reserved: "border-state-reserved/70 bg-state-reserved/40",
  late: "border-state-late/80 bg-state-late/50",
  seated: "border-state-seated/70 bg-state-seated/40",
  overdue: "border-state-over/70 bg-state-over/40",
};

export interface CanvasItem {
  id: string;
  type: string;
  label: string;
  posX: number;
  posY: number;
  width: number;
  height: number;
  rotation?: number;
}

const TONE_TAG: Record<TableTone, string> = {
  free: "border-info/50",
  reserved: "border-state-reserved/60",
  late: "border-state-late",
  seated: "border-state-seated/70",
  overdue: "border-state-over",
};
// The words under a table are read on the card colour, so they use the text shade of each state.
const TONE_TEXT: Record<TableTone, string> = {
  free: "text-info",
  reserved: "text-info",
  late: "text-warning",
  seated: "text-success",
  overdue: "text-destructive",
};
const TONE_WHEN: Record<Exclude<TableTone, "free">, MessageKey> = {
  reserved: "floor.tag.due",
  late: "floor.tag.late",
  seated: "floor.tag.until",
  overdue: "floor.tag.over",
};

const TONE_LABEL: Record<Exclude<TableTone, "free">, MessageKey> = {
  reserved: "floor.table.reservedLabel",
  late: "floor.table.lateLabel",
  seated: "floor.table.seatedLabel",
  overdue: "floor.table.overdueLabel",
};

/** A table as a floor layout leaves it: closed, joined with others, or as it is. */
function layoutLabel(table: CanvasTable, names: Record<string, string>, t: Translate): string {
  const seats = t("common.seats", { count: table.seats });
  if (table.closed) return t("layouts.edit.tableClosed", { name: table.name, seats });
  if (!table.joined) return t("layouts.edit.tableLabel", { name: table.name, seats });
  const others = table.joined.tables.filter((id) => id !== table.id).map((id) => names[id] ?? "");
  return t("layouts.edit.tableJoined", { name: table.name, others: others.join(" + ") });
}

/** A clock time small enough for a table top: 20:30, or 8:30 where the app shows twelve-hour times. */
function useCompactTime(): (time: string) => string {
  const format = useUiStore((state) => state.timeFormat);
  return (time) => {
    if (format === "24h") return time;
    const [hours, minutes] = time.split(":");
    return `${Number(hours) % 12 || 12}:${minutes}`;
  };
}

const NODE = 80;
const MARGIN = 24;
const MIN_HEIGHT = 480;
// A plan that needs less shrinking than this to fit the screen is shrunk by default (a tablet). Below it the names
// would be too small to read, so the plan opens at its real size and scrolls sideways (a phone).
const AUTO_FIT_MIN = 0.7;
// A plan with room to spare is enlarged, up to this much, but only when the gain is worth a change of size.
const MIN_GROW = 1.08;
const MAX_GROW = 1.6;

// Edit handles are 20 px discs. Their tap area grows to 44 px, mostly outwards, so it takes little from the table or
// element underneath and the areas of two handles on a 40 px element meet without overlapping.
const HANDLE =
  "absolute -top-2 flex size-5 items-center justify-center rounded-full border border-foreground/40 bg-card text-[10px] text-foreground shadow-sm before:absolute before:-top-4 before:-bottom-2 before:content-[''] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";
const HANDLE_LEFT = "-left-2 z-10 before:-left-4 before:-right-2 hover:bg-accent";
const HANDLE_RIGHT = "-right-2 before:-left-2 before:-right-4 hover:bg-destructive-solid hover:text-white";
// A table or a piece that is held is lifted off the floor: a little larger, with a shadow, above everything else.
const HELD = "z-20 scale-105 cursor-grabbing drop-shadow-[0_10px_12px_rgb(0_0_0/0.3)]";

// The floor under the tables: a quiet grid to read the plan against, and dots to snap to while arranging it.
const FLOOR_GRID = {
  backgroundImage:
    "linear-gradient(var(--floor-line) 1px, transparent 1px), linear-gradient(90deg, var(--floor-line) 1px, transparent 1px)",
  backgroundSize: "96px 96px",
};
const FLOOR_DOTS = {
  backgroundImage: "radial-gradient(circle, var(--floor-line) 1.5px, transparent 1.5px)",
  backgroundSize: "24px 24px",
};
// Room under the lowest table for the tag with the guest's name.
const TAG_ROOM = 28;

// `last` is the latest position or size of the gesture. It is saved from here when the pointer lifts, because the
// state that draws it can still be one move behind at that moment.
type DragTarget = {
  kind: "table" | "item";
  id: string;
  pointerId: number;
  node: Element;
  offsetX: number;
  offsetY: number;
  scale: number;
  last?: { x: number; y: number };
};
type ResizeTarget = {
  id: string;
  pointerId: number;
  node: Element;
  startX: number;
  startY: number;
  startW: number;
  startH: number;
  scale: number;
  last?: { w: number; h: number };
};

/** What the editor asks of the plan it shows: what part of it is on the screen, and to bring a piece into view. */
export interface FloorCanvasHandle {
  /** The part of the plan now on the screen, in plan coordinates. `bottom` is where something lies over the screen. */
  visibleArea: (bottom?: number) => PlanRect | null;
  reveal: (key: string) => void;
}

/** How a table or a piece is named between the plan and its editor: its kind and its id. */
export const nodeKey = (kind: "table" | "item", id: string) => `${kind}:${id}`;

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export function FloorCanvas({
  tables,
  items = [],
  mode,
  locked = false,
  selected: selectedProp,
  onSelect,
  handle,
  venueId,
  onSeat,
  onMove,
  onMoveRequest,
  onOpen,
  onQuickStatus,
  moving = false,
  highlight,
  onTableUpdate,
  onItemUpdate,
  onDeleteItem,
  itemsFixed = false,
  onPick,
  picked = [],
}: {
  tables: CanvasTable[];
  items?: CanvasItem[];
  mode: "view" | "edit";
  /**
   * The plan of the editor while it is only looked at: drawn exactly as when it is arranged, but nothing can be
   * moved and a finger on a table scrolls the page. Only read in edit mode.
   */
  locked?: boolean;
  /**
   * The table or piece that is picked out while arranging, as `nodeKey` names it: the one that shows its handles.
   * Left out, the plan keeps track of it itself.
   */
  selected?: string | null;
  onSelect?: (key: string | null) => void;
  handle?: Ref<FloorCanvasHandle>;
  /** Enables the reservation card on occupied tables (view mode only). */
  venueId?: string;
  onSeat?: (tableId: string) => void;
  onMove?: (reservationId: string, targetTableId: string) => void;
  /** Called from "Move to…" in a seated table's card, for moving it without dragging. */
  onMoveRequest?: (tableId: string) => void;
  /** A click, tap or Enter on a table a party holds: open that reservation. */
  onOpen?: (tableId: string) => void;
  /** The card's one-tap action: seat the party that is due, or end the visit of the one seated. */
  onQuickStatus?: (tableId: string, status: "seated" | "attended") => void;
  /** A party is being moved: free tables are the targets, everything else steps back. */
  moving?: boolean;
  /** Tables to point out, for instance those of the reservation under the pointer in a list. */
  highlight?: string[];
  /** `keys` is true for a step with the arrow keys, so the editor can count a run of them as one change. */
  onTableUpdate?: (tableId: string, layout: { x?: number; y?: number; rotation?: number }, keys?: boolean) => void;
  onItemUpdate?: (
    itemId: string,
    layout: { x?: number; y?: number; rotation?: number; width?: number; height?: number },
    keys?: boolean,
  ) => void;
  onDeleteItem?: (itemId: string) => void;
  /** Only tables are arranged: walls, the bar and the like are part of the picture. */
  itemsFixed?: boolean;
  /** A tap on a table of a locked editor's plan, which makes each table a button. `picked` are the ones chosen so far. */
  onPick?: (tableId: string) => void;
  picked?: string[];
}) {
  const tr = useT();
  // Arranged: tables and pieces can be dragged, turned and stepped with the keys. Otherwise the plan is a picture.
  const arranging = mode === "edit" && !locked;
  const picking = mode === "edit" && locked && onPick !== undefined;
  const hintId = useId();
  const displayTime = useTimeDisplay();
  const compactTime = useCompactTime();
  const canvasRef = useRef<HTMLDivElement>(null);
  const [posOverrides, setPosOverrides] = useState<Record<string, { x: number; y: number }>>({});
  const [sizeOverrides, setSizeOverrides] = useState<Record<string, { w: number; h: number }>>({});
  const dragRef = useRef<DragTarget | null>(null);
  const resizeRef = useRef<ResizeTarget | null>(null);
  // What is held now, so it is drawn lifted off the floor.
  const [held, setHeld] = useState<string | null>(null);
  // One table or piece is picked out at a time, and only that one shows its handles: a plan where every table
  // carries a handle is hard to read on a phone, and a thumb that means to drag a table turns it instead.
  const [ownSelected, setOwnSelected] = useState<string | null>(null);
  const selected = selectedProp === undefined ? ownSelected : selectedProp;
  const select = (key: string | null) => {
    setOwnSelected(key);
    onSelect?.(key);
  };
  const frameRef = useRef<HTMLDivElement>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  const text = useTextScale();
  const [zoomChoice, setZoomChoice] = useState<"fit" | "actual" | null>(null);
  // While something is dragged or resized the scale stays put, so the plan does not shrink or grow under the finger.
  const [heldScale, setHeldScale] = useState<number | null>(null);
  const [more, setMore] = useState({ left: false, right: false });

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setFrameWidth(frame.clientWidth));
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  function updateMore() {
    const frame = frameRef.current;
    if (!frame) return;
    const left = frame.scrollLeft > 1;
    const right = frame.scrollLeft + frame.clientWidth < frame.scrollWidth - 1;
    setMore((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }

  const posOf = (kind: "table" | "item", id: string, x: number, y: number) =>
    posOverrides[nodeKey(kind, id)] ?? { x, y };
  const sizeOf = (id: string, w: number, h: number) => sizeOverrides[id] ?? { w, h };

  function startDrag(e: React.PointerEvent, kind: "table" | "item", id: string, x: number, y: number) {
    if (!arranging || e.button > 0) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      kind,
      id,
      pointerId: e.pointerId,
      node: e.currentTarget,
      offsetX: (e.clientX - rect.left) / scale - x,
      offsetY: (e.clientY - rect.top) / scale - y,
      scale,
    };
    setHeldScale(scale);
    setHeld(nodeKey(kind, id));
    select(nodeKey(kind, id));
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.max(0, snap((e.clientX - rect.left) / drag.scale - drag.offsetX));
    const y = Math.max(0, snap((e.clientY - rect.top) / drag.scale - drag.offsetY));
    drag.last = { x, y };
    setPosOverrides((prev) => ({ ...prev, [nodeKey(drag.kind, drag.id)]: { x, y } }));
  }

  // The place shown during a gesture is dropped when it ends: from then on the plan is drawn from what its owner
  // passes, so a move that is undone or discarded there does not stay on the screen.
  function endDrag(commit: boolean) {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    const pos = drag.last;
    if (commit && pos) {
      if (drag.kind === "table") onTableUpdate?.(drag.id, { x: pos.x, y: pos.y });
      else onItemUpdate?.(drag.id, { x: pos.x, y: pos.y });
    }
    setPosOverrides({});
    setHeld(null);
    setHeldScale(null);
    if (!commit && drag.node.hasPointerCapture?.(drag.pointerId)) drag.node.releasePointerCapture(drag.pointerId);
  }

  function startResize(e: React.PointerEvent, item: CanvasItem) {
    if (!arranging || e.button > 0) return;
    // The handle sits inside the element, which would otherwise take the same press as the start of a drag.
    e.stopPropagation();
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
    setHeldScale(scale);
    setHeld(nodeKey("item", item.id));
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onResizeMove(e: React.PointerEvent) {
    const r = resizeRef.current;
    if (!r) return;
    const w = Math.max(SNAP, snap(r.startW + (e.clientX - r.startX) / r.scale));
    const h = Math.max(SNAP, snap(r.startH + (e.clientY - r.startY) / r.scale));
    r.last = { w, h };
    setSizeOverrides((prev) => ({ ...prev, [r.id]: { w, h } }));
  }

  function endResize(commit: boolean) {
    const r = resizeRef.current;
    if (!r) return;
    resizeRef.current = null;
    const size = r.last;
    if (commit && size) onItemUpdate?.(r.id, { width: size.w, height: size.h });
    setSizeOverrides({});
    setHeld(null);
    setHeldScale(null);
    if (!commit && r.node.hasPointerCapture?.(r.pointerId)) r.node.releasePointerCapture(r.pointerId);
  }

  // Escape puts back what is being dragged or resized. It does not leave arranging: that is the editor's Cancel.
  // biome-ignore lint/correctness/useExhaustiveDependencies: The listener only reads refs and state setters; it is bound while something is held.
  useEffect(() => {
    if (!held) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || (!dragRef.current && !resizeRef.current)) return;
      e.preventDefault();
      e.stopPropagation();
      endDrag(false);
      endResize(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [held]);

  // A gesture that was under way when arranging stopped (a save started) is dropped, not sent.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Runs only when arranging stops.
  useEffect(() => {
    if (arranging) return;
    endDrag(false);
    endResize(false);
  }, [arranging]);

  /** One step on the grid with an arrow key, five with Shift, for a table or a piece that has the focus. */
  function step(e: React.KeyboardEvent, kind: "table" | "item", id: string, x: number, y: number) {
    const arrow = ARROWS[e.key];
    if (!arranging || !arrow || e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    const by = (e.shiftKey ? 5 : 1) * SNAP;
    const next = { x: Math.max(0, snap(x + arrow[0] * by)), y: Math.max(0, snap(y + arrow[1] * by)) };
    if (next.x === x && next.y === y) return;
    if (kind === "table") onTableUpdate?.(id, next, true);
    else onItemUpdate?.(id, next, true);
  }

  function rotate(itemId: string, rotation: number, kind: "table" | "item") {
    const next = (rotation + 90) % 360;
    if (kind === "table") onTableUpdate?.(itemId, { rotation: next });
    else onItemUpdate?.(itemId, { rotation: next });
  }

  // The plan uses absolute pixel positions. When it is wider than the screen it is either shrunk to fit or shown at
  // its real size and scrolled sideways; the bar under it says which and switches between the two.
  const tableNames = Object.fromEntries(tables.map((t) => [t.id, t.name]));
  const extentX = Math.max(
    ...tables.map((t) => posOf("table", t.id, t.posX, t.posY).x + NODE),
    ...items.map((i) => posOf("item", i.id, i.posX, i.posY).x + sizeOf(i.id, i.width, i.height).w),
    0,
  );
  const extentY = Math.max(
    ...tables.map((t) => posOf("table", t.id, t.posX, t.posY).y + NODE),
    ...items.map((i) => posOf("item", i.id, i.posX, i.posY).y + sizeOf(i.id, i.width, i.height).h),
    0,
  );
  // Looked at, the plan starts at its first table, so no empty strip on the left or above takes room from the tables.
  // Arranged, it keeps its real origin: positions are saved from there.
  const cropX =
    mode === "view" && tables.length + items.length > 0
      ? Math.max(0, Math.min(...tables.map((t) => t.posX), ...items.map((i) => i.posX)) - MARGIN)
      : 0;
  const cropY =
    mode === "view" && tables.length + items.length > 0
      ? Math.max(0, Math.min(...tables.map((t) => t.posY), ...items.map((i) => i.posY)) - MARGIN)
      : 0;
  const naturalWidth = extentX - cropX + MARGIN;
  const naturalHeight =
    mode === "view" ? Math.max(240, extentY - cropY + MARGIN + TAG_ROOM) : Math.max(MIN_HEIGHT, extentY + MARGIN);
  // Names on the tables are drawn in pixels, so the whole plan grows with the person's text size instead.
  const ratio = frameWidth > 0 ? Math.floor((frameWidth / (naturalWidth * text)) * 1000) / 1000 : 1;
  const fit = Math.min(ratio, 1);
  const zoom = zoomChoice ?? (fit >= AUTO_FIT_MIN ? "fit" : "actual");
  // A plan narrower than the screen grows to fill it while it is only looked at, so names on the tables are easier to
  // read from a distance. While it is being arranged it keeps its real size.
  const grow = mode === "view" && ratio >= MIN_GROW ? Math.min(ratio, MAX_GROW) : 1;
  const scale = heldScale ?? Math.round((fit < 1 ? (zoom === "fit" ? fit : 1) : grow) * text * 1000) / 1000;
  const scaled = scale !== 1;
  const canvasWidth = scale > 1 ? Math.max(naturalWidth, Math.floor(frameWidth / scale)) : naturalWidth;

  // biome-ignore lint/correctness/useExhaustiveDependencies: Canvas overflow must be remeasured after geometry or zoom changes; updateMore reads live DOM dimensions.
  useEffect(updateMore, [frameWidth, naturalWidth, scale]);

  useImperativeHandle(
    handle,
    () => ({
      visibleArea(bottom) {
        const canvas = canvasRef.current?.getBoundingClientRect();
        const frame = frameRef.current?.getBoundingClientRect();
        if (!canvas || !frame || frame.width === 0) return null;
        const left = Math.max(frame.left, 0);
        const right = Math.min(frame.right, window.innerWidth);
        const top = Math.max(frame.top, 0);
        const low = Math.min(frame.bottom, window.innerHeight, bottom ?? window.innerHeight);
        // With the plan off the screen, the part of it its frame shows is the best answer.
        const onScreen = right - left >= 48 && low - top >= 48;
        const area = onScreen
          ? { left, top, width: right - left, height: low - top }
          : { left: frame.left, top: frame.top, width: frame.width, height: frame.height };
        return {
          x: (area.left - canvas.left) / scale + cropX,
          y: (area.top - canvas.top) / scale + cropY,
          width: area.width / scale,
          height: area.height / scale,
        };
      },
      reveal(key) {
        const node = canvasRef.current?.querySelector(`[data-node="${CSS.escape(key)}"]`);
        node?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "smooth" });
      },
    }),
    [scale, cropX, cropY],
  );

  return (
    <div className="overflow-hidden rounded-xl border bg-floor">
      <div className="relative">
      <div
        ref={frameRef}
        data-testid="floor-frame"
        // While it is arranged, a tall plan scrolls inside a frame shorter than the screen: tables take the finger
        // there, so there must always be page above or below the plan to scroll the page with.
        className={cn("overflow-x-auto overscroll-x-contain", arranging && "max-h-[70svh] overflow-y-auto")}
        onScroll={updateMore}
      >
      <div style={scaled ? { width: canvasWidth * scale, height: naturalHeight * scale, overflow: "hidden" } : undefined}>
      <div
        ref={canvasRef}
        data-testid="floor-canvas"
        className={cn("relative bg-floor", scaled ? "origin-top-left" : "w-full")}
        style={{
          ...(scaled
            ? { width: canvasWidth, height: naturalHeight, transform: `scale(${scale})` }
            : { minWidth: naturalWidth, height: naturalHeight }),
          ...(arranging ? FLOOR_DOTS : FLOOR_GRID),
        }}
        onPointerDown={(e) => {
          if (arranging && e.target === e.currentTarget) select(null);
        }}
      >
        {arranging && (
          <span id={hintId} className="sr-only">
            {tr("floor.arrange.keysHint")}
          </span>
        )}
        {items.map((item) => {
          const movable = arranging && !itemsFixed;
          const pos = posOf("item", item.id, item.posX, item.posY);
          const size = sizeOf(item.id, item.width, item.height);
          const rotation = item.rotation ?? 0;
          const key = nodeKey("item", item.id);
          const name = FLOOR_ITEM_TYPES[item.type]?.label ?? item.type;
          // On a piece too thin to hold both, the resize handle would sit on the delete handle: it keeps clear of it.
          const resizeTop = Math.max(size.h - 8, 20);
          // The two handles of a small piece would cover it, so they stand above it where the plan has the room.
          const above = Math.min(size.w, size.h) < 48 && pos.y - cropY >= 24 && "-top-6";
          return (
            // biome-ignore lint/a11y: While the floor is arranged a piece is a named group that takes the focus, so the arrow keys can move it and its handles have a subject.
            <div
              key={item.id}
              data-node={key}
              data-held={held === key ? "" : undefined}
              data-selected={movable && selected === key ? "" : undefined}
              style={{ left: pos.x - cropX, top: pos.y - cropY, width: size.w, height: size.h }}
              className={cn(
                "absolute select-none rounded-sm outline-none",
                movable && [
                  "cursor-move touch-none transition-[scale,filter] duration-150 motion-reduce:transition-none",
                  "focus-visible:ring-[3px] focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-floor",
                  selected === key && "z-[5] ring-2 ring-tint ring-offset-2 ring-offset-floor",
                  held === key && HELD,
                ],
              )}
              {...(movable
                ? { role: "group", tabIndex: 0, "aria-label": name, "aria-describedby": hintId }
                : {})}
              onFocus={movable ? (e) => e.target === e.currentTarget && select(key) : undefined}
              onKeyDown={(e) => step(e, "item", item.id, item.posX, item.posY)}
              onPointerDown={(e) => movable && startDrag(e, "item", item.id, item.posX, item.posY)}
              onPointerMove={onPointerMove}
              onPointerUp={() => endDrag(true)}
              onPointerCancel={() => endDrag(false)}
            >
              {/* The drawing itself is decoration. In the editor the piece is named: by its group while it is arranged, by the drawing while it is only looked at. */}
              <div
                className="absolute inset-0"
                style={{ transform: `rotate(${rotation}deg)` }}
                {...(mode === "edit" && !movable ? { role: "img", "aria-label": name } : {})}
              >
                <FloorItemShape type={item.type} />
              </div>
              {movable && selected === key && (
                <>
                  <button
                    type="button"
                    aria-label={tr("floor.arrange.rotateNamed", { name })}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => rotate(item.id, rotation, "item")}
                    className={cn(HANDLE, HANDLE_LEFT, above)}
                  >
                    <RotateCwIcon className="size-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={tr("floor.arrange.removeNamed", { name })}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => onDeleteItem?.(item.id)}
                    className={cn(HANDLE, HANDLE_RIGHT, above)}
                  >
                    <XIcon className="size-3" />
                  </button>
                  <div
                    title={tr("floor.resize")}
                    style={{ top: resizeTop }}
                    onPointerDown={(e) => startResize(e, item)}
                    onPointerMove={onResizeMove}
                    onPointerUp={() => endResize(true)}
                    onPointerCancel={() => endResize(false)}
                    className="absolute -right-1.5 size-3.5 cursor-nwse-resize touch-none rounded-sm border border-foreground/40 bg-card shadow-sm before:absolute before:-left-1.5 before:-top-1.5 before:-bottom-6 before:-right-6 before:content-['']"
                  />
                </>
              )}
            </div>
          );
        })}

        {/* Joined tables stand on one band, so they read as one table from across the room. */}
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible">
          {tables.map((t) => {
            if (!t.joined || t.joined.tables[0] !== t.id) return null;
            const points = t.joined.tables.flatMap((id) => {
              const member = tables.find((other) => other.id === id);
              if (!member) return [];
              const pos = posOf("table", id, member.posX, member.posY);
              return [`${pos.x - cropX + NODE / 2},${pos.y - cropY + NODE / 2}`];
            });
            return (
              <polyline key={t.id} data-testid="floor-join" points={points.join(" ")} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={26} className="stroke-tint/45" />
            );
          })}
        </svg>

        {tables.map((t) => {
          const pos = posOf("table", t.id, t.posX, t.posY);
          const shape = shapeOf(t.shape);
          const size = tableSize(shape, t.seats);
          const rotation = t.rotation ?? 0;
          // A long or oval table is shallow: its name gets one line.
          const shallow = shape === "long" || shape === "oval";
          const nameLines = shallow ? 1 : 2;
          const room = textRoom(shape, size, rotation, 2);
          const movableInView = mode === "view" && t.occupied;
          const seatable = mode === "view" && open(t);
          const closedHere = Boolean(t.closed) && !t.occupied;
          const tone = toneOf(t);
          const pointedOut = highlight?.includes(t.id) ?? false;
          const shownTime = t.state === "seated" ? t.until : t.time;
          const key = nodeKey("table", t.id);
          const chosen = (arranging && selected === key) || picked.includes(t.id);
          return (
            <FloorTableCard
              key={t.id}
              venueId={venueId}
              table={t}
              tableNames={tableNames}
              enabled={Boolean(movableInView) && !moving}
              onMoveRequest={onMoveRequest ? () => onMoveRequest(t.id) : undefined}
              onOpen={onOpen ? () => onOpen(t.id) : undefined}
              onQuickStatus={onQuickStatus ? (status) => onQuickStatus(t.id, status) : undefined}
            >
            {/* biome-ignore lint/a11y: The canvas node is a pointer drag handle and a named group moved with the arrow keys while the floor is arranged, and a keyboard-operable table target in view mode; role and label depend on mode. */}
            <div
              data-node={key}
              data-held={held === key ? "" : undefined}
              data-selected={chosen ? "" : undefined}
              style={{ left: pos.x - cropX, top: pos.y - cropY, width: NODE, height: NODE }}
              className={cn(
                "group absolute select-none outline-none",
                arranging
                  ? "cursor-move touch-none transition-[opacity,scale,filter] duration-150 motion-reduce:transition-none"
                  : "transition-opacity",
                ((mode === "view" && !closedHere) || picking) && "cursor-pointer",
                held === key && HELD,
                moving && t.occupied && "pointer-events-none opacity-40",
              )}
              data-tone={mode === "view" ? (closedHere ? "closed" : tone) : undefined}
              role={seatable || movableInView || picking ? "button" : arranging ? "group" : closedHere ? "img" : undefined}
              tabIndex={seatable || movableInView || arranging || picking ? 0 : undefined}
              aria-pressed={picking ? chosen : undefined}
              aria-describedby={arranging ? hintId : undefined}
              onFocus={arranging ? (e) => e.target === e.currentTarget && select(key) : undefined}
              // A free table is named by its own text, so the name always contains what is drawn on it.
              aria-label={
                picking || closedHere
                  ? layoutLabel(t, tableNames, tr)
                  : seatable && t.joined
                  ? tr("floor.table.joinedLabel", { names: t.joined.tables.map((id) => tableNames[id] ?? "").join(" + "), seats: tr("common.seats", { count: t.joined.seats }) })
                  : seatable
                  ? t.bookable === false
                    ? t.next
                      ? tr("floor.table.freeUntilLabel", { name: t.name, seats: tr("common.seats", { count: t.seats }), time: displayTime(t.next.time) })
                      : tr("floor.table.bookingConflict", { name: t.name, seats: t.seats })
                    : undefined
                  : mode === "view"
                    ? tr(shownTime ? TONE_LABEL[tone as Exclude<TableTone, "free">] : "floor.table.occupiedLabel", {
                        name: t.name,
                        guest: t.guestName || tr("floor.table.reserved"),
                        guests: guestsText(t.partySize),
                        time: shownTime ? displayTime(shownTime) : "",
                      })
                    : arranging
                      ? tr("floor.arrange.tableNamed", { name: t.name, seats: tr("common.seats", { count: t.seats }) })
                      : undefined
              }
              onKeyDown={
                arranging
                  ? (e) => step(e, "table", t.id, t.posX, t.posY)
                  : seatable || picking
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        if (picking) onPick?.(t.id);
                        else onSeat?.(t.id);
                      }
                    }
                  : undefined
              }
              draggable={movableInView}
              onDragStart={
                movableInView
                  ? (e) => {
                      e.dataTransfer.setData("text/plain", t.reservationId ?? t.id);
                      e.dataTransfer.effectAllowed = "move";
                    }
                  : undefined
              }
              onPointerDown={(e) => startDrag(e, "table", t.id, t.posX, t.posY)}
              onPointerMove={onPointerMove}
              onPointerUp={() => endDrag(true)}
              onPointerCancel={() => endDrag(false)}
              onDragOver={(e) => {
                if (seatable) e.preventDefault();
              }}
              onDrop={(e) => {
                if (seatable) {
                  e.preventDefault();
                  const reservationId = e.dataTransfer.getData("text/plain");
                  if (reservationId) onMove?.(reservationId, t.id);
                }
              }}
              onClick={() => {
                if (picking) onPick?.(t.id);
                else if (seatable) onSeat?.(t.id);
              }}
              data-highlighted={pointedOut ? "" : undefined}
            >
              <div className={cn("absolute inset-0", closedHere && "opacity-45")} style={{ transform: `rotate(${rotation}deg)` }}>
                {!closedHere && chairPositions(shape, t.seats, size).map((c) => (
                  <div
                    key={`${c.x}:${c.y}`}
                    className={cn(
                      "absolute h-[15px] w-[17px] rounded-[5px] border transition-colors",
                      TONE_CHAIR[mode === "view" ? tone : "free"],
                    )}
                    style={{
                      left: NODE / 2 + c.x - 8.5,
                      top: NODE / 2 + c.y - 7.5,
                      transform: `rotate(${(Math.atan2(c.y, c.x) * 180) / Math.PI + 90}deg)`,
                    }}
                  />
                ))}
                <div
                  className={cn(
                    "absolute flex flex-col items-center justify-center border-2 text-center transition-colors group-focus-visible:ring-[3px] group-focus-visible:ring-foreground group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-background",
                    "shadow-[0_1px_3px_rgb(0_0_0/0.16)]",
                    shape === "round" ? "rounded-full" : shape === "oval" ? "rounded-[50%]" : "rounded-lg",
                    closedHere ? "border-dashed border-foreground/60 bg-muted text-foreground" : TONE_TOP[mode === "view" ? tone : "free"],
                    ((mode === "view" && !closedHere) || picking) && "group-hover:ring-2 group-hover:ring-tint/50",
                    seatable && "group-hover:border-tint",
                    moving && seatable && "border-tint ring-2 ring-tint/60 motion-safe:animate-pulse",
                    (pointedOut || chosen) && "ring-[3px] ring-tint ring-offset-2 ring-offset-floor",
                  )}
                  style={{
                    left: NODE / 2 - size.w / 2,
                    top: NODE / 2 - size.h / 2,
                    width: size.w,
                    height: size.h,
                  }}
                >
                  <div
                    className="flex flex-col items-center justify-center"
                    style={{ transform: `rotate(${-rotation}deg)` }}
                  >
                    <span
                      // The name is drawn upright, so on a turned table it has only the room a level line has across
                      // it. A name that does not fit is cut with an ellipsis and stays whole in the tooltip.
                      title={t.name}
                      className={cn(
                        "font-semibold leading-tight",
                        t.name.length > 12 ? "text-[9px]" : t.name.length > 7 ? "text-[10px]" : "text-[11px]",
                        nameLines === 1 ? "block truncate" : "line-clamp-2 text-balance break-words",
                      )}
                      style={{ maxWidth: room }}
                    >
                      {t.name}
                    </span>
                    {/* People, always with the icon: the party at the table, or the seats of a free one. */}
                    <span aria-hidden="true" className="mt-px flex items-center justify-center gap-0.5 text-[10px] leading-none font-medium tabular-nums opacity-90">
                      <UsersIcon className="size-2.5" strokeWidth={2.5} />
                      {t.occupied && mode === "view" ? (t.partySize ?? t.seats) : t.seats}
                    </span>
                    {seatable && (
                      <span className="sr-only">
                        {t.bookable === false
                          ? tr("floor.table.conflictHint")
                          : tr("floor.table.seatable", { seats: tr("common.seats", { count: t.seats }) })}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              {mode === "view" && (tone === "late" || tone === "overdue") && (
                // Late and over time also carry a mark, so they are not told apart by colour alone.
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-0.5 right-0.5 z-[2] flex size-[18px] items-center justify-center rounded-full border bg-card shadow-sm",
                    TONE_TAG[tone],
                    TONE_TEXT[tone],
                  )}
                >
                  <ClockAlertIcon className="size-3" strokeWidth={2.5} />
                </span>
              )}
              {mode === "view" && (t.occupied || (t.next && t.bookable === false && !t.closed && !t.joined)) && (
                // Who holds the table and until when, in words, under the table where there is room to read it.
                <span
                  data-testid="floor-name-tag"
                  aria-hidden="true"
                  className={cn(
                    "animate-in fade-in-0 zoom-in-95 duration-200 absolute left-1/2 top-full z-[2] -mt-2.5 flex max-w-[8.5rem] -translate-x-1/2 flex-col items-center rounded-lg border bg-card px-2 py-0.5 text-center leading-tight text-card-foreground shadow-sm",
                    TONE_TAG[tone],
                  )}
                >
                  {t.occupied && t.guestName && <span className="max-w-full truncate text-[11px] font-semibold">{t.guestName}</span>}
                  <span className={cn("text-[10px] font-medium whitespace-nowrap tabular-nums", TONE_TEXT[tone])}>
                    {t.occupied
                      ? shownTime
                        ? tr(TONE_WHEN[tone as Exclude<TableTone, "free">], { time: compactTime(shownTime) })
                        : tr("floor.table.reserved")
                      : tr("floor.tag.next", { time: compactTime(t.next?.time ?? "") })}
                  </span>
                </span>
              )}
              {(closedHere || (t.joined?.tables[0] === t.id && !t.occupied)) && (
                // Said in words under the table, because a faded table and a band alone are easy to miss.
                <span
                  aria-hidden="true"
                  className="absolute left-1/2 top-full z-[2] -mt-2.5 -translate-x-1/2 rounded-lg border bg-card px-2 py-0.5 text-[10px] leading-tight font-medium whitespace-nowrap text-muted-foreground shadow-sm"
                >
                  {closedHere ? tr("layouts.edit.closed") : tr("layouts.edit.joinedTag", { count: t.joined?.seats ?? 0 })}
                </span>
              )}
              {arranging && chosen && (
                <button
                  type="button"
                  aria-label={tr("floor.arrange.rotateNamed", { name: t.name })}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => rotate(t.id, rotation, "table")}
                  className={cn(HANDLE, HANDLE_LEFT)}
                >
                  <RotateCwIcon className="size-3" />
                </button>
              )}
            </div>
            </FloorTableCard>
          );
        })}
      </div>
      </div>
      </div>
      {(["left", "right"] as const).map((side) => (
        <div
          key={side}
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-y-0 w-6 from-foreground/15 to-transparent transition-opacity duration-200",
            side === "left" ? "left-0 bg-gradient-to-r" : "right-0 bg-gradient-to-l",
            more[side] ? "opacity-100" : "opacity-0",
          )}
        />
      ))}
      </div>
      {fit < 1 && (
        <div className="flex items-center justify-between gap-2 border-t bg-card py-1 pl-3 pr-1 text-xs text-muted-foreground">
          <span>
            {zoom === "fit" ? tr("floor.zoom.fitted", { percent: Math.round(fit * 100) }) : tr("floor.zoom.scrollHint")}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="shrink-0 text-foreground"
            onClick={() => setZoomChoice(zoom === "fit" ? "actual" : "fit")}
          >
            {zoom === "fit" ? <MaximizeIcon className="size-4" /> : <MinimizeIcon className="size-4" />}
            {zoom === "fit" ? tr("floor.zoom.actual") : tr("floor.zoom.fit")}
          </Button>
        </div>
      )}
    </div>
  );
}
