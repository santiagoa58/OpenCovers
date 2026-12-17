import type { CanvasItem, CanvasTable, NodeKind, Point, Size } from "./canvas-model";
import { NODE } from "./canvas-styles";
import type { PlanRect } from "./geometry";

const MARGIN = 24;
const MIN_HEIGHT = 480;
// A plan that needs less shrinking than this to fit the screen is shrunk by default (a tablet). Below it the names
// would be too small to read, so the plan opens at its real size and scrolls sideways (a phone).
const AUTO_FIT_MIN = 0.7;
// A plan with room to spare is enlarged, up to this much, but only when the gain is worth a change of size.
const MIN_GROW = 1.08;
const MAX_GROW = 1.6;
// Room under the lowest table for the tag with the guest's name.
const TAG_ROOM = 28;

export type Zoom = "fit" | "actual";

export interface PlanSize {
  /** The empty strip left of and above the first table that is not drawn. */
  cropX: number;
  cropY: number;
  naturalWidth: number;
  naturalHeight: number;
}

export interface PlanPlacement {
  posOf: (kind: NodeKind, id: string, x: number, y: number) => Point;
  sizeOf: (id: string, w: number, h: number) => Size;
}

/** How far the plan reaches, right and down, with what is being dragged or resized where it is held now. */
function extent(tables: CanvasTable[], items: CanvasItem[], { posOf, sizeOf }: PlanPlacement): Point {
  const tableEnds = tables.map((t) => posOf("table", t.id, t.posX, t.posY));
  const itemEnds = items.map((i) => {
    const pos = posOf("item", i.id, i.posX, i.posY);
    const size = sizeOf(i.id, i.width, i.height);
    return { x: pos.x + size.w, y: pos.y + size.h };
  });
  return {
    x: Math.max(...tableEnds.map((p) => p.x + NODE), ...itemEnds.map((p) => p.x), 0),
    y: Math.max(...tableEnds.map((p) => p.y + NODE), ...itemEnds.map((p) => p.y), 0),
  };
}

// Looked at, the plan starts at its first table, so no empty strip on the left or above takes room from the tables.
// Arranged, it keeps its real origin: positions are saved from there.
function crop(tables: CanvasTable[], items: CanvasItem[], mode: "view" | "edit"): Point {
  if (mode !== "view" || tables.length + items.length === 0) return { x: 0, y: 0 };
  return {
    x: Math.max(0, Math.min(...tables.map((t) => t.posX), ...items.map((i) => i.posX)) - MARGIN),
    y: Math.max(0, Math.min(...tables.map((t) => t.posY), ...items.map((i) => i.posY)) - MARGIN),
  };
}

/** The plan at its real size: where it starts and how much room it takes. */
export function planSize(
  tables: CanvasTable[],
  items: CanvasItem[],
  mode: "view" | "edit",
  placement: PlanPlacement,
): PlanSize {
  const end = extent(tables, items, placement);
  const start = crop(tables, items, mode);
  return {
    cropX: start.x,
    cropY: start.y,
    naturalWidth: end.x - start.x + MARGIN,
    naturalHeight:
      mode === "view" ? Math.max(240, end.y - start.y + MARGIN + TAG_ROOM) : Math.max(MIN_HEIGHT, end.y + MARGIN),
  };
}

export interface PlanScale {
  /** How much the plan must shrink to fit the screen, 1 or less. */
  fit: number;
  zoom: Zoom;
  scale: number;
  canvasWidth: number;
}

/** The size the plan is drawn at, before the person's text size: shrunk to fit, its real size, or grown. */
function baseScale(fit: number, zoom: Zoom, grow: number): number {
  if (fit >= 1) return grow;
  return zoom === "fit" ? fit : 1;
}

/**
 * The plan uses absolute pixel positions. When it is wider than the screen it is either shrunk to fit or shown at
 * its real size and scrolled sideways; the bar under it says which and switches between the two.
 */
export function planScale({
  frameWidth,
  naturalWidth,
  text,
  mode,
  zoomChoice,
  heldScale,
}: {
  frameWidth: number;
  naturalWidth: number;
  text: number;
  mode: "view" | "edit";
  zoomChoice: Zoom | null;
  heldScale: number | null;
}): PlanScale {
  // Names on the tables are drawn in pixels, so the whole plan grows with the person's text size instead.
  const ratio = frameWidth > 0 ? Math.floor((frameWidth / (naturalWidth * text)) * 1000) / 1000 : 1;
  const fit = Math.min(ratio, 1);
  const zoom = zoomChoice ?? (fit >= AUTO_FIT_MIN ? "fit" : "actual");
  // A plan narrower than the screen grows to fill it while it is only looked at, so names on the tables are easier to
  // read from a distance. While it is being arranged it keeps its real size.
  const grow = mode === "view" && ratio >= MIN_GROW ? Math.min(ratio, MAX_GROW) : 1;
  const scale = heldScale ?? Math.round(baseScale(fit, zoom, grow) * text * 1000) / 1000;
  const canvasWidth = scale > 1 ? Math.max(naturalWidth, Math.floor(frameWidth / scale)) : naturalWidth;
  return { fit, zoom, scale, canvasWidth };
}

/** The part of the plan on the screen, in plan coordinates, from where the canvas and its frame are drawn. */
export function visiblePart(
  canvas: DOMRect,
  frame: DOMRect,
  bottom: number | undefined,
  plan: { scale: number; cropX: number; cropY: number },
): PlanRect {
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
    x: (area.left - canvas.left) / plan.scale + plan.cropX,
    y: (area.top - canvas.top) / plan.scale + plan.cropY,
    width: area.width / plan.scale,
    height: area.height / plan.scale,
  };
}
