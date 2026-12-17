/** Where a table stands on the floor plan, as the box it takes there. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Placed {
  x: number;
  y: number;
  shape: string;
  seats: number;
  rotation: number;
}

/** The size the staff app draws a table at (`apps/web/src/components/floor/geometry.ts`, `tableSize`). */
function drawnSize(shape: string, seats: number): { w: number; h: number } {
  if (shape === "rectangle" || shape === "rect") return { w: 64, h: 46 };
  if (shape === "square") return { w: 52, h: 52 };
  if (shape === "long") return { w: Math.min(Math.max(Math.ceil(seats / 2) * 20 + 14, 110), 220), h: 36 };
  if (shape === "oval") return { w: Math.min(56 + seats * 4, 96), h: 44 };
  const d = Math.min(46 + seats * 3, 60);
  return { w: d, h: d };
}

/** The box a table takes: drawn from its top left corner, turned about its middle. */
export function boxOf({ x, y, shape, seats, rotation }: Placed): Box {
  const { w, h } = drawnSize(shape, seats);
  const turn = (rotation * Math.PI) / 180;
  const across = Math.abs(w * Math.cos(turn)) + Math.abs(h * Math.sin(turn));
  const down = Math.abs(w * Math.sin(turn)) + Math.abs(h * Math.cos(turn));
  const [cx, cy] = [x + w / 2, y + h / 2];
  return { left: cx - across / 2, top: cy - down / 2, right: cx + across / 2, bottom: cy + down / 2 };
}

const gapBetween = (a: Box, b: Box) =>
  Math.hypot(Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom));
const longest = (box: Box) => Math.max(box.right - box.left, box.bottom - box.top);
const middle = (box: Box) => [(box.left + box.right) / 2, (box.top + box.bottom) / 2] as const;

/** Whether the straight line between two points passes through a box. */
function crosses([x1, y1]: readonly [number, number], [x2, y2]: readonly [number, number], box: Box): boolean {
  for (let step = 1; step < 20; step++) {
    const [x, y] = [x1 + ((x2 - x1) * step) / 20, y1 + ((y2 - y1) * step) / 20];
    if (x > box.left && x < box.right && y > box.top && y < box.bottom) return true;
  }
  return false;
}

/**
 * Whether two tables stand next to each other, so they can be pushed together: closer than the larger one is long,
 * with no other table of the room between them. Tables that were never placed share a spot and count as together.
 */
export function standTogether(a: Box, b: Box, others: Box[]): boolean {
  const gap = gapBetween(a, b);
  if (gap === 0) return true;
  if (gap >= Math.max(longest(a), longest(b))) return false;
  return !others.some((other) => other !== a && other !== b && crosses(middle(a), middle(b), other));
}
