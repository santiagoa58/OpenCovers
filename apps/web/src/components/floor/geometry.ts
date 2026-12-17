import { NODE } from "./canvas-styles";

/** Pure table layout geometry; no React state or DOM dependencies. */
export const GRID_SNAP = 8;

export const snap = (v: number) => Math.round(v / GRID_SNAP) * GRID_SNAP;

// Older data and the demo template say "rect" for a rectangular table.
export const shapeOf = (shape: string | undefined) => (shape === "rect" ? "rectangle" : (shape ?? "round"));

export function tableSize(shape: string | undefined, seats: number): { w: number; h: number } {
  if (shape === "rectangle") return { w: 64, h: 46 };
  if (shape === "square") return { w: 52, h: 52 };
  // A long (banquet) table gets about 20 px per chair along each side.
  if (shape === "long") return { w: Math.min(Math.max(Math.ceil(seats / 2) * 20 + 14, 110), 220), h: 36 };
  if (shape === "oval") return { w: Math.min(56 + seats * 4, 96), h: 44 };
  const d = Math.min(46 + seats * 3, 60);
  return { w: d, h: d };
}

/**
 * The room a label drawn upright has on a table: the table's width when it lies flat, its depth when it stands on end,
 * and in between the chord a horizontal line makes across the turned table.
 */
function labelRoom(size: { w: number; h: number }, rotation: number): number {
  const across = Math.abs(Math.sin((rotation * Math.PI) / 180));
  return Math.min(size.w, across < 0.001 ? size.w : size.h / across) - 6;
}

/** The width a line of text can take on a table. A round or oval top is narrower away from its middle line. */
export function textRoom(shape: string, size: { w: number; h: number }, rotation: number, lines: number): number {
  if (shape === "round") {
    const r = size.w / 2 - 2;
    const reach = Math.min(lines * 5, r - 4);
    return Math.floor(2 * Math.sqrt(r * r - reach * reach)) - 2;
  }
  if (shape === "oval") return Math.floor(labelRoom(size, rotation) * (lines > 2 ? 0.7 : 0.8));
  return labelRoom(size, rotation);
}

const CHAIR_GAP = 8;

type Chair = { x: number; y: number };

/** A rectangular or long table: half the chairs along each long side, the first half on top. */
function sideChairs(seats: number, size: { w: number; h: number }): Chair[] {
  const pts: Chair[] = [];
  const perSide = Math.ceil(seats / 2);
  const span = size.w - 14;
  for (let i = 0; i < seats; i++) {
    if (i < perSide) {
      pts.push({ x: -span / 2 + ((i + 0.5) / perSide) * span, y: -(size.h / 2 + CHAIR_GAP) });
    } else {
      pts.push({ x: span / 2 - ((i - perSide + 0.5) / perSide) * span, y: size.h / 2 + CHAIR_GAP });
    }
  }
  return pts;
}

/** Chairs evenly round an ellipse, the first at the top. A circle is an ellipse with equal radii. */
function ringChairs(seats: number, rx: number, ry: number): Chair[] {
  const pts: Chair[] = [];
  for (let i = 0; i < seats; i++) {
    const a = (i / seats) * 2 * Math.PI - Math.PI / 2;
    pts.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry });
  }
  return pts;
}

/** A chair `along` a side of a square table, `half` from its middle: top, right, bottom or left. */
function onSide(side: number, along: number, half: number): Chair {
  if (side === 0) return { x: along, y: -half };
  if (side === 1) return { x: half, y: along };
  if (side === 2) return { x: -along, y: half };
  return { x: -half, y: -along };
}

// Spread the chairs over the four sides (top, bottom, right, left first), centered on each side.
function squareChairs(seats: number, size: { w: number; h: number }): Chair[] {
  const pts: Chair[] = [];
  const half = size.w / 2 + CHAIR_GAP;
  const span = size.w - 12;
  const order = [0, 2, 1, 3];
  for (const side of order) {
    const count = Math.floor(seats / 4) + (order.indexOf(side) < seats % 4 ? 1 : 0);
    for (let k = 0; k < count; k++) {
      pts.push(onSide(side, -span / 2 + ((k + 0.5) / count) * span, half));
    }
  }
  return pts;
}

export function chairPositions(
  shape: string | undefined,
  seats: number,
  size: { w: number; h: number },
): { x: number; y: number }[] {
  if (shape === "rectangle" || shape === "long") return sideChairs(seats, size);
  // Chairs go round the outline, a little off the ellipse so they sit beside the table edge.
  if (shape === "oval") return ringChairs(seats, size.w / 2 + CHAIR_GAP, size.h / 2 + CHAIR_GAP);
  if (shape === "square") return squareChairs(seats, size);
  const radius = size.w / 2 + CHAIR_GAP;
  return ringChairs(seats, radius, radius);
}

/**
 * Where a new table goes on the plan: the first free cell of a grid read row by row. A table the engine has just
 * made sits at the top left corner, so without this three new tables are one pile until each is dragged away.
 */
export function freeTableCell(taken: { posX: number; posY: number }[], columns = 5): { x: number; y: number } {
  const node = 80;
  const pitch = node + 2 * GRID_SNAP;
  const origin = 3 * GRID_SNAP;
  for (let cell = 0; ; cell += 1) {
    const x = origin + (cell % columns) * pitch;
    const y = origin + Math.floor(cell / columns) * pitch;
    if (!taken.some((table) => Math.abs(table.posX - x) < node && Math.abs(table.posY - y) < node)) return { x, y }; // i18n-ok
  }
}

export interface PlanRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Where a new piece goes on the plan: the free place nearest the middle of the part of the plan the person is
 * looking at, on the grid. A piece dropped at the corner of the plan can land off the screen or under a table,
 * and then nobody sees that it was added.
 */
export function freeSpot(view: PlanRect, size: { width: number; height: number }, taken: PlanRect[]): { x: number; y: number } {
  const step = 2 * GRID_SNAP;
  const gap = GRID_SNAP;
  const minX = Math.max(0, Math.ceil((view.x + gap) / step) * step);
  const minY = Math.max(0, Math.ceil((view.y + gap) / step) * step);
  const maxX = view.x + view.width - size.width - gap;
  const maxY = view.y + view.height - size.height - gap;
  const middleX = view.x + view.width / 2 - size.width / 2;
  const middleY = view.y + view.height / 2 - size.height / 2;
  let best: { x: number; y: number; far: number } | null = null;
  for (let y = minY; y <= maxY; y += step) {
    for (let x = minX; x <= maxX; x += step) {
      const far = (x - middleX) ** 2 + (y - middleY) ** 2;
      if (best && far >= best.far) continue;
      const free = !taken.some(
        (other) =>
          x < other.x + other.width + gap &&
          other.x < x + size.width + gap &&
          y < other.y + other.height + gap &&
          other.y < y + size.height + gap,
      );
      if (free) best = { x, y, far };
    }
  }
  // A view with no room left still shows the piece: in its middle, over whatever is there.
  return best ? { x: best.x, y: best.y } : { x: Math.max(0, snap(middleX)), y: Math.max(0, snap(middleY)) };
}

/**
 * The tables to draw. A table that the layout closes, with another table standing on its very place, is left out: the room
 * has the other one there, and the two drawn on top of each other cannot be read.
 */
export function withoutCovered<T extends { id: string; posX: number; posY: number; closed?: boolean; occupied?: boolean }>(tables: T[]): T[] {
  const covers = (top: T, under: T) => !top.closed && top.id !== under.id && Math.abs(top.posX - under.posX) < NODE / 2 && Math.abs(top.posY - under.posY) < NODE / 2;
  return tables.filter((table) => !table.closed || table.occupied || !tables.some((other) => covers(other, table)));
}
