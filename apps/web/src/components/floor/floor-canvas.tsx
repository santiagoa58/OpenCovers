import { useEffect, useRef, useState } from "react";
import { MaximizeIcon, MinimizeIcon, RotateCwIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useT, type MessageKey } from "@/i18n";
import { useTimeDisplay } from "@/lib/time-format";
import { useUiStore } from "@/stores/ui-store";
import { FloorTableCard } from "./floor-table-card";
import { FloorItemShape } from "./floor-item-shape";
import { guestsText } from "./guests-text";
import { FLOOR_SKINS } from "./skins";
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

const TONE_TOP: Record<Exclude<TableTone, "free">, string> = {
  reserved: "border-info bg-info-soft text-info",
  late: "border-warning bg-warning-soft text-warning",
  seated: "border-success bg-success-soft text-success",
  overdue: "border-destructive bg-danger-soft text-destructive",
};
const TONE_SEAT: Record<TableTone, string> = {
  free: "bg-tabletop",
  reserved: "bg-info-soft",
  late: "bg-warning-soft",
  seated: "bg-success-soft",
  overdue: "bg-danger-soft",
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
  free: "",
  reserved: "border-info/60",
  late: "border-warning",
  seated: "border-success/70",
  overdue: "border-destructive",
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
const HANDLE_RIGHT = "-right-2 before:-left-2 before:-right-4 hover:bg-destructive hover:text-white";

// Faint grain lines for wooden table tops, drawn with the theme's wood edge colour.
const WOOD_GRAIN =
  "repeating-linear-gradient(90deg, transparent 0 6px, color-mix(in oklab, var(--wood-edge) 25%, transparent) 6px 7px)";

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
  const skin = FLOOR_SKINS[useUiStore((s) => s.floorSkin)];
  const canvasRef = useRef<HTMLDivElement>(null);
  const [posOverrides, setPosOverrides] = useState<Record<string, { x: number; y: number }>>({});
  const [sizeOverrides, setSizeOverrides] = useState<Record<string, { w: number; h: number }>>({});
  const dragRef = useRef<DragTarget | null>(null);
  const resizeRef = useRef<ResizeTarget | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [frameWidth, setFrameWidth] = useState(0);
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
  const naturalWidth = extentX + MARGIN;
  const naturalHeight = Math.max(MIN_HEIGHT, extentY + MARGIN);
  const ratio = frameWidth > 0 ? Math.floor((frameWidth / naturalWidth) * 1000) / 1000 : 1;
  const fit = Math.min(ratio, 1);
  const zoom = zoomChoice ?? (fit >= AUTO_FIT_MIN ? "fit" : "actual");
  // A plan narrower than the screen grows to fill it while it is only looked at, so names on the tables are easier to
  // read from a distance. While it is being arranged it keeps its real size.
  const grow = mode === "view" && ratio >= MIN_GROW ? Math.min(ratio, MAX_GROW) : 1;
  const scale = heldScale ?? (fit < 1 ? (zoom === "fit" ? fit : 1) : grow);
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
          ...skin.floor(mode),
        }}
      >
        {items.map((item) => {
          const pos = posOf("item", item.id, item.posX, item.posY);
          const size = sizeOf(item.id, item.width, item.height);
          const rotation = item.rotation ?? 0;
          return (
            <div
              key={item.id}
              style={{ left: pos.x, top: pos.y, width: size.w, height: size.h }}
              className={cn("absolute select-none", mode === "edit" && "cursor-move touch-none")}
              onPointerDown={(e) => startDrag(e, "item", item.id, item.posX, item.posY)}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              <div
                className={cn("absolute inset-0", skin.itemShadow)}
                style={{ transform: `rotate(${rotation}deg)` }}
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
          // A long or oval table is shallow: its name gets one line, and the guest and the party size share the next.
          const shallow = shape === "long" || shape === "oval";
          const nameLines = t.occupied || shallow || (t.next && t.bookable === false) ? 1 : 2;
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
              style={{ left: pos.x, top: pos.y, width: NODE, height: NODE }}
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
                      "absolute h-[15px] w-[17px] rounded-[5px] border border-wood-edge bg-wood",
                      skin.chairShadow,
                    )}
                    style={{
                      left: NODE / 2 + c.x - 8.5,
                      top: NODE / 2 + c.y - 7.5,
                      transform: `rotate(${(Math.atan2(c.y, c.x) * 180) / Math.PI + 90}deg)`,
                    }}
                  >
                    <div className="absolute inset-x-0 top-0 h-[4px] rounded-t-[5px] bg-wood-edge" />
                    <div
                      className={cn(
                        "absolute inset-x-[2px] top-[5px] bottom-[1px] rounded-[3px] transition-colors",
                        mode === "view" ? TONE_SEAT[tone] : "bg-tabletop",
                      )}
                    />
                  </div>
                ))}
                <div
                  className={cn(
                    "absolute flex flex-col items-center justify-center border-2 text-center transition-colors group-focus-visible:ring-[3px] group-focus-visible:ring-foreground group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-background",
                    skin.tableShadow,
                    shape === "round" ? "rounded-full" : shape === "oval" ? "rounded-[50%]" : "rounded-lg",
                    tone !== "free" && mode === "view"
                      ? TONE_TOP[tone]
                      : shape === "round"
                        ? "border-border bg-tabletop text-[oklch(0.25_0.02_70)]"
                        : "border-wood-edge bg-wood text-[oklch(0.25_0.02_70)]",
                    // A free table with a party due soon: still free, with a dashed edge and the arrival time on it.
                    // The table top is light wood in both palettes, so this blue is the same dark one in both.
                    seatable && t.next && t.bookable === false && "border-dashed border-[oklch(0.45_0.15_255)]",
                    mode === "view" && "group-hover:ring-2 group-hover:ring-primary/50",
                    seatable && "group-hover:border-primary",
                    moving && seatable && "border-primary ring-2 ring-primary/60 motion-safe:animate-pulse",
                    pointedOut && "ring-[3px] ring-primary ring-offset-2 ring-offset-floor",
                  )}
                  style={{
                    left: NODE / 2 - size.w / 2,
                    top: NODE / 2 - size.h / 2,
                    width: size.w,
                    height: size.h,
                    ...(!t.occupied && shape !== "round" ? { backgroundImage: WOOD_GRAIN } : {}),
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
                    {t.occupied ? (
                      <span
                        className={cn(
                          "flex max-w-full text-[10px] leading-tight",
                          shallow ? "items-baseline justify-center gap-1" : "flex-col items-center",
                        )}
                        style={{ maxWidth: shallow ? room - 4 : room }}
                      >
                        {t.guestName && mode !== "view" && <span className="max-w-full truncate font-medium">{t.guestName}</span>}
                        <span className="shrink-0 whitespace-nowrap tabular-nums">
                          {shownTime
                            ? `${t.state === "seated" ? "→ " : ""}${compactTime(shownTime)}`
                            : tr("floor.table.pax", { party: t.partySize ?? "?" })}
                        </span>
                      </span>
                    ) : (
                      <>
                        <span aria-hidden="true" className="flex items-baseline justify-center gap-1 text-[10px] font-medium tabular-nums">
                          {t.seats}
                          {seatable && t.next && t.bookable === false && (
                            <span className="text-[9px] font-semibold text-[oklch(0.42_0.15_255)]">
                              {compactTime(t.next.time)}
                            </span>
                          )}
                        </span>
                        {seatable && (
                          <span className="sr-only">
                            {t.bookable === false
                              ? tr("floor.table.conflictHint")
                              : tr("floor.table.seatable", { seats: tr("common.seats", { count: t.seats }) })}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
              {mode === "view" && t.occupied && t.guestName && (
                // The guest's name sits under the table, where it has room to be read whole.
                <span
                  data-testid="floor-name-tag"
                  className={cn(
                    "animate-in fade-in-0 zoom-in-90 duration-300 absolute left-1/2 top-full z-[2] -mt-2 flex max-w-[7.5rem] -translate-x-1/2 items-baseline gap-1 rounded-full border bg-card px-2 py-0.5 text-[11px] leading-tight font-medium text-card-foreground shadow-sm",
                    TONE_TAG[tone],
                  )}
                >
                  <span className="truncate">{t.guestName}</span>
                  {t.partySize !== undefined && <span className="shrink-0 text-muted-foreground tabular-nums">{t.partySize}</span>}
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
