import type { MessageKey } from "@/i18n";
import type { TableTone } from "./canvas-model";

/** The square each table is drawn in, chairs included. */
export const NODE = 80;

// A table says what it is doing with its whole top, not with an outline: one solid colour per state.
export const TONE_TOP: Record<TableTone, string> = {
  free: "border-state-free-edge bg-state-free text-state-free-foreground",
  reserved: "border-state-reserved bg-state-reserved text-white",
  late: "border-state-late bg-state-late text-state-late-foreground",
  seated: "border-state-seated bg-state-seated text-white",
  overdue: "border-state-over bg-state-over text-white",
};
export const TONE_CHAIR: Record<TableTone, string> = {
  free: "border-state-free-edge bg-state-free",
  reserved: "border-state-reserved/70 bg-state-reserved/40",
  late: "border-state-late/80 bg-state-late/50",
  seated: "border-state-seated/70 bg-state-seated/40",
  overdue: "border-state-over/70 bg-state-over/40",
};

export const TONE_TAG: Record<TableTone, string> = {
  free: "border-info/50",
  reserved: "border-state-reserved/60",
  late: "border-state-late",
  seated: "border-state-seated/70",
  overdue: "border-state-over",
};
// The words under a table are read on the card colour, so they use the text shade of each state.
export const TONE_TEXT: Record<TableTone, string> = {
  free: "text-info",
  reserved: "text-info",
  late: "text-warning",
  seated: "text-success",
  overdue: "text-destructive",
};
export const TONE_WHEN: Record<Exclude<TableTone, "free">, MessageKey> = {
  reserved: "floor.tag.due",
  late: "floor.tag.late",
  seated: "floor.tag.until",
  overdue: "floor.tag.over",
};

export const TONE_LABEL: Record<Exclude<TableTone, "free">, MessageKey> = {
  reserved: "floor.table.reservedLabel",
  late: "floor.table.lateLabel",
  seated: "floor.table.seatedLabel",
  overdue: "floor.table.overdueLabel",
};

// Edit handles are 20 px discs. Their tap area grows to 44 px, mostly outwards, so it takes little from the table or
// element underneath and the areas of two handles on a 40 px element meet without overlapping.
export const HANDLE =
  "absolute -top-2 flex size-5 items-center justify-center rounded-full border border-foreground/40 bg-card text-[10px] text-foreground shadow-sm before:absolute before:-top-4 before:-bottom-2 before:content-[''] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";
export const HANDLE_LEFT = "-left-2 z-10 before:-left-4 before:-right-2 hover:bg-accent";
export const HANDLE_RIGHT = "-right-2 before:-left-2 before:-right-4 hover:bg-destructive-solid hover:text-white";
// A table or a piece that is held is lifted off the floor: a little larger, with a shadow, above everything else.
export const HELD = "z-20 scale-105 cursor-grabbing drop-shadow-[0_10px_12px_rgb(0_0_0/0.3)]";

// The floor under the tables: a quiet grid to read the plan against, and dots to snap to while arranging it.
export const FLOOR_GRID = {
  backgroundImage:
    "linear-gradient(var(--floor-line) 1px, transparent 1px), linear-gradient(90deg, var(--floor-line) 1px, transparent 1px)",
  backgroundSize: "96px 96px",
};
export const FLOOR_DOTS = {
  backgroundImage: "radial-gradient(circle, var(--floor-line) 1.5px, transparent 1.5px)",
  backgroundSize: "24px 24px",
};
