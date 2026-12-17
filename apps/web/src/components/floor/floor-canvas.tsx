import { useId, useRef, type Ref } from "react";
import type { CanvasItem, CanvasTable, FloorCanvasHandle } from "./canvas-model";
import { JoinBands } from "./join-bands";
import { withoutCovered } from "./geometry";
import { layoutSender } from "./plan-edits";
import { PlanFrame } from "./plan-frame";
import { PlanItems, PlanTables, type NodeContext, type TableCallbacks } from "./plan-nodes";
import type { PlanState } from "./table-facts";
import { useCanvasHandle } from "./use-canvas-handle";
import { useNodeSelection } from "./use-node-selection";
import { usePlanGestures } from "./use-plan-gestures";
import { usePlanView } from "./use-plan-view";

interface FloorCanvasProps extends TableCallbacks {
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
  /** On a locked editor's plan: a table can also be dragged to another place, which is sent to `onTableUpdate`. */
  dragToMove?: boolean;
}

/** The floor plan: looked at during service, arranged in the editor, or picked from in a locked editor. */
export function FloorCanvas({
  tables,
  items = [],
  mode,
  locked = false,
  selected: chosen,
  onSelect,
  handle,
  moving = false,
  highlight,
  onTableUpdate,
  onItemUpdate,
  onDeleteItem,
  itemsFixed = false,
  picked = [],
  dragToMove = false,
  ...calls
}: FloorCanvasProps) {
  // Arranged: tables and pieces can be dragged, turned and stepped with the keys. Otherwise the plan is a picture.
  const arranging = mode === "edit" && !locked;
  const picking = mode === "edit" && locked && calls.onPick !== undefined;
  const draggable = arranging || (picking && dragToMove);
  const plan: PlanState = { mode, arranging, picking, moving, draggable };
  const hintId = useId();
  const canvasRef = useRef<HTMLDivElement>(null);
  const { selected, select } = useNodeSelection(chosen, onSelect);
  const sendLayout = layoutSender(onTableUpdate, onItemUpdate);
  const gestures = usePlanGestures({ arranging, draggable, canvasRef, select, sendLayout });
  const drawn = withoutCovered(tables);
  const view = usePlanView({ tables: drawn, items, mode, placement: gestures, heldScale: gestures.heldScale });
  useCanvasHandle(handle, canvasRef, view.frameRef, view);

  const ctx: NodeContext = {
    ...gestures,
    plan,
    hintId,
    selected,
    select,
    scale: view.scale,
    crop: { x: view.cropX, y: view.cropY },
    sendLayout,
  };
  return (
    <PlanFrame view={view} canvasRef={canvasRef} arranging={arranging} hintId={hintId} onDeselect={() => select(null)}>
      <PlanItems items={items} ctx={ctx} itemsFixed={itemsFixed} onDeleteItem={onDeleteItem} />
      <JoinBands tables={drawn} posOf={gestures.posOf} crop={ctx.crop} />
      <PlanTables tables={drawn} ctx={ctx} picked={picked} highlight={highlight} calls={calls} />
    </PlanFrame>
  );
}
