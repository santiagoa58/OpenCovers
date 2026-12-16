import type { PlanRect } from "./geometry";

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

/** What the editor asks of the plan it shows: what part of it is on the screen, and to bring a piece into view. */
export interface FloorCanvasHandle {
  /** The part of the plan now on the screen, in plan coordinates. `bottom` is where something lies over the screen. */
  visibleArea: (bottom?: number) => PlanRect | null;
  reveal: (key: string) => void;
}

export type NodeKind = "table" | "item";

/** Where something sits on the plan, or how large it is. */
export type Point = { x: number; y: number };
export type Size = { w: number; h: number };

/** A change to where a table or a piece stands, how it is turned, or (a piece only) how large it is. */
export type NodeLayout = { x?: number; y?: number; rotation?: number; width?: number; height?: number };

/** How a table or a piece is named between the plan and its editor: its kind and its id. */
export const nodeKey = (kind: NodeKind, id: string) => `${kind}:${id}`;

/** Free to give to a party now. */
export const isOpen = (table: CanvasTable) => !table.occupied && !table.closed;

/** How a table is painted. The label on the table and its accessible name say the same in words. */
export type TableTone = "free" | "reserved" | "late" | "seated" | "overdue";

export function toneOf(table: CanvasTable): TableTone {
  if (!table.occupied) return "free";
  if (table.state === "seated") return table.overdue ? "overdue" : "seated";
  if (table.state === "reserved") return table.late ? "late" : "reserved";
  // Older callers know only "occupied".
  return "seated";
}
