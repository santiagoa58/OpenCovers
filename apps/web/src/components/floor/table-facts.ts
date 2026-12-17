import { isOpen, nodeKey, toneOf, type CanvasTable, type TableTone } from "./canvas-model";

/** What the plan is doing as a whole, which decides what a table on it can do. */
export interface PlanState {
  mode: "view" | "edit";
  /** Tables and pieces can be dragged, turned and stepped with the keys. Otherwise the plan is a picture. */
  arranging: boolean;
  /** A locked editor's plan where each table is a button that picks it. */
  picking: boolean;
  /** A table can be dragged to another place: while arranging, and on a plan where a tap picks and a drag moves. */
  draggable: boolean;
  /** A party is being moved: free tables are the targets, everything else steps back. */
  moving: boolean;
}

/** What one table on the plan is and can do now. */
export interface TableFacts {
  key: string;
  tone: TableTone;
  /** The colour it is drawn in: its tone while the plan is only looked at, free in the editor. */
  paint: TableTone;
  /** A party holds it and it is only looked at: it can be dragged onto another table. */
  movableInView: boolean | undefined;
  /** Free, and the plan is only looked at: a tap seats or books someone there. */
  seatable: boolean;
  /** The floor layout closes it and nobody is there. */
  closedHere: boolean;
  /** A tap does something: it is looked at and not closed, or it is picked on a locked editor's plan. */
  tappable: boolean;
  pointedOut: boolean;
  /** Picked out while arranging, or chosen on a locked editor's plan. */
  chosen: boolean;
  /** The time its party is due, or is due to leave when it is seated. */
  shownTime: string | undefined;
}

export function tableFacts(
  table: CanvasTable,
  plan: PlanState,
  marks: { selected: string | null; picked: string[]; highlight?: string[] },
): TableFacts {
  const key = nodeKey("table", table.id);
  const tone = toneOf(table);
  const closedHere = Boolean(table.closed) && !table.occupied;
  return {
    key,
    tone,
    paint: plan.mode === "view" ? tone : "free",
    movableInView: plan.mode === "view" && table.occupied,
    seatable: plan.mode === "view" && isOpen(table),
    closedHere,
    tappable: (plan.mode === "view" && !closedHere) || plan.picking,
    pointedOut: marks.highlight?.includes(table.id) ?? false,
    chosen: (plan.arranging && marks.selected === key) || marks.picked.includes(table.id),
    shownTime: table.state === "seated" ? table.until : table.time,
  };
}
