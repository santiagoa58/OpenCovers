import { useEffect, useRef, useState } from "react";
import { ClockAlertIcon, MaximizeIcon, MinimizeIcon, RotateCwIcon, UsersIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useT, type MessageKey } from "@/i18n";
import { useTimeDisplay } from "@/lib/time-format";
import { useTextScale } from "@/lib/text-scale";
import { useUiStore } from "@/stores/ui-store";
import { FloorTableCard } from "./floor-table-card";
import { FloorItemShape } from "./floor-item-shape";
import { FLOOR_ITEM_TYPES } from "@/lib/floor-item-types";
import { guestsText } from "./guests-text";
import { GRID_SNAP as SNAP, snap, shapeOf, tableSize, textRoom, chairPositions } from "./geometry";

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
}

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
  offsetX: number;
  offsetY: number;
  scale: number;
  last?: { x: number; y: number };
};
type ResizeTarget = {
  id: string;
  startX: number;
  startY: number;
  startW: number;
  startH: number;
  scale: number;
  last?: { w: number; h: number };
};

export function FloorCanvas({
  tables,
  items = [],
  mode,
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
}: {
  tables: CanvasTable[];
  items?: CanvasItem[];
  mode: "view" | "edit";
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
  onTableUpdate?: (tableId: string, layout: { x?: number; y?: number; rotation?: number }) => void;
  onItemUpdate?: (
    itemId: string,
    layout: { x?: number; y?: number; rotation?: number; width?: number; height?: number },
  ) => void;
  onDeleteItem?: (itemId: string) => void;
}) {
  const tr = useT();
  const displayTime = useTimeDisplay();
  const compactTime = useCompactTime();
  const canvasRef = useRef<HTMLDivElement>(null);
  const [posOverrides, setPosOverrides] = useState<Record<string, { x: number; y: number }>>({});
  const [sizeOverrides, setSizeOverrides] = useState<Record<string, { w: number; h: number }>>({});
  const dragRef = useRef<DragTarget | null>(null);
  const resizeRef = useRef<ResizeTarget | null>(null);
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
    posOverrides[`${kind}:${id}`] ?? { x, y };
  const sizeOf = (id: string, w: number, h: number) => sizeOverrides[id] ?? { w, h };

  function startDrag(e: React.PointerEvent, kind: "table" | "item", id: string, x: number, y: number) {
    if (mode !== "edit") return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragRef.current = {
      kind,
      id,
      offsetX: (e.clientX - rect.left) / scale - x,
      offsetY: (e.clientY - rect.top) / scale - y,
      scale,
    };
    setHeldScale(scale);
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
    setPosOverrides((prev) => ({ ...prev, [`${drag.kind}:${drag.id}`]: { x, y } }));
  }

  function onPointerUp() {
    const drag = dragRef.current;
    if (!drag) return;
    const pos = drag.last;
    if (pos) {
      if (drag.kind === "table") onTableUpdate?.(drag.id, { x: pos.x, y: pos.y });
      else onItemUpdate?.(drag.id, { x: pos.x, y: pos.y });
    }
    dragRef.current = null;
    setHeldScale(null);
  }

  function startResize(e: React.PointerEvent, item: CanvasItem) {
    if (mode !== "edit") return;
    // The handle sits inside the element, which would otherwise take the same press as the start of a drag.
    e.stopPropagation();
    resizeRef.current = {
      id: item.id,
      startX: e.clientX,
      startY: e.clientY,
      startW: item.width,
      startH: item.height,
      scale,
    };
    setHeldScale(scale);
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

  function onResizeUp() {
    const r = resizeRef.current;
    if (!r) return;
    const size = r.last;
    if (size) onItemUpdate?.(r.id, { width: size.w, height: size.h });
    resizeRef.current = null;
    setHeldScale(null);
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

  return (
    <div className="overflow-hidden rounded-xl border bg-floor">
      <div className="relative">
      <div ref={frameRef} data-testid="floor-frame" className="overflow-x-auto overscroll-x-contain" onScroll={updateMore}>
      <div style={scaled ? { width: canvasWidth * scale, height: naturalHeight * scale, overflow: "hidden" } : undefined}>
      <div
        ref={canvasRef}
        data-testid="floor-canvas"
        className={cn("relative bg-floor", scaled ? "origin-top-left" : "w-full")}
        style={{
          ...(scaled
            ? { width: canvasWidth, height: naturalHeight, transform: `scale(${scale})` }
            : { minWidth: naturalWidth, height: naturalHeight }),
          ...(mode === "edit" ? FLOOR_DOTS : FLOOR_GRID),
        }}
      >
        {items.map((item) => {
          const pos = posOf("item", item.id, item.posX, item.posY);
          const size = sizeOf(item.id, item.width, item.height);
          const rotation = item.rotation ?? 0;
          return (
            <div
              key={item.id}
              style={{ left: pos.x - cropX, top: pos.y - cropY, width: size.w, height: size.h }}
              className={cn("absolute select-none", mode === "edit" && "cursor-move touch-none")}
              onPointerDown={(e) => startDrag(e, "item", item.id, item.posX, item.posY)}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              {/* The drawing itself is decoration. While editing, the piece is named, so Rotate and Delete next to it have a subject. */}
              <div
                className="absolute inset-0"
                style={{ transform: `rotate(${rotation}deg)` }}
                {...(mode === "edit" ? { role: "img", "aria-label": FLOOR_ITEM_TYPES[item.type]?.label ?? item.type } : {})}
              >
                <FloorItemShape type={item.type} />
              </div>
              {mode === "edit" && (
                <>
                  <button
                    type="button"
                    aria-label={tr("floor.rotate")}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => rotate(item.id, rotation, "item")}
                    className={cn(HANDLE, HANDLE_LEFT)}
                  >
                    <RotateCwIcon className="size-3" />
                  </button>
                  <button
                    type="button"
                    aria-label={tr("common.delete")}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => onDeleteItem?.(item.id)}
                    className={cn(HANDLE, HANDLE_RIGHT)}
                  >
                    ×
                  </button>
                  <div
                    title={tr("floor.resize")}
                    onPointerDown={(e) => startResize(e, item)}
                    onPointerMove={onResizeMove}
                    onPointerUp={onResizeUp}
                    onPointerCancel={onResizeUp}
                    className="absolute -bottom-1.5 -right-1.5 size-3.5 cursor-nwse-resize touch-none rounded-sm border border-foreground/40 bg-card shadow-sm before:absolute before:-left-1 before:-top-1 before:-bottom-5 before:-right-5 before:content-['']"
                  />
                </>
              )}
            </div>
          );
        })}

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
          const seatable = mode === "view" && !t.occupied;
          const tone = toneOf(t);
          const pointedOut = highlight?.includes(t.id) ?? false;
          const shownTime = t.state === "seated" ? t.until : t.time;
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
            {/* biome-ignore lint/a11y: The canvas node is a pointer drag handle in edit mode and a keyboard-operable table target in view mode; role and label depend on mode. */}
            <div
              style={{ left: pos.x - cropX, top: pos.y - cropY, width: NODE, height: NODE }}
              className={cn(
                "group absolute select-none outline-none transition-opacity",
                mode === "edit" ? "cursor-move touch-none" : "cursor-pointer",
                moving && t.occupied && "pointer-events-none opacity-40",
              )}
              data-tone={mode === "view" ? tone : undefined}
              role={seatable || movableInView ? "button" : undefined}
              tabIndex={seatable || movableInView ? 0 : undefined}
              // A free table is named by its own text, so the name always contains what is drawn on it.
              aria-label={
                seatable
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
                    : undefined
              }
              onKeyDown={
                seatable
                  ? (e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSeat?.(t.id);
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
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onDragOver={(e) => {
                if (mode === "view" && !t.occupied) e.preventDefault();
              }}
              onDrop={(e) => {
                if (mode === "view" && !t.occupied) {
                  e.preventDefault();
                  const reservationId = e.dataTransfer.getData("text/plain");
                  if (reservationId) onMove?.(reservationId, t.id);
                }
              }}
              onClick={() => {
                if (mode === "view" && !t.occupied) onSeat?.(t.id);
              }}
              data-highlighted={pointedOut ? "" : undefined}
            >
              <div className="absolute inset-0" style={{ transform: `rotate(${rotation}deg)` }}>
                {chairPositions(shape, t.seats, size).map((c) => (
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
                    TONE_TOP[mode === "view" ? tone : "free"],
                    mode === "view" && "group-hover:ring-2 group-hover:ring-tint/50",
                    seatable && "group-hover:border-tint",
                    moving && seatable && "border-tint ring-2 ring-tint/60 motion-safe:animate-pulse",
                    pointedOut && "ring-[3px] ring-tint ring-offset-2 ring-offset-floor",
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
              {mode === "view" && (t.occupied || (t.next && t.bookable === false)) && (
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
              {mode === "edit" && (
                <button
                  type="button"
                  aria-label={tr("floor.rotate")}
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
