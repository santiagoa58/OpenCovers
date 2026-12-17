import { nodeKey, type CanvasItem, type CanvasTable, type NodeKind, type NodeLayout, type Point, type Size } from "./canvas-model";
import { arrowStep, nextRotation } from "./plan-edits";
import { PlanItem } from "./plan-item";
import { PlanTable, type TableActions, type TableCard } from "./plan-table";
import { tableFacts, type PlanState } from "./table-facts";
import type { DragNode } from "./use-drag-gesture";
import type { PointerHandlers } from "./use-plan-gestures";

/** What every table and piece on the plan shares: the plan's state, what is picked out and held, and the gestures. */
export interface NodeContext {
  plan: PlanState;
  hintId: string;
  selected: string | null;
  select: (key: string | null) => void;
  held: string | null;
  /** The gesture that just ended was a drag: the click after it is not a tap. Asked once. */
  consumeDrag: () => boolean;
  posOf: (kind: NodeKind, id: string, x: number, y: number) => Point;
  sizeOf: (id: string, w: number, h: number) => Size;
  scale: number;
  crop: Point;
  dragHandlers: (node: DragNode, scale: number) => PointerHandlers;
  resizeHandlers: (item: CanvasItem, scale: number) => PointerHandlers;
  sendLayout: (kind: NodeKind, id: string, layout: NodeLayout, keys?: boolean) => void;
}

/** Where a node is drawn on the canvas: where it stands now, the crop of the plan taken off. */
function placeOf(ctx: NodeContext, kind: NodeKind, id: string, x: number, y: number): Point {
  const pos = ctx.posOf(kind, id, x, y);
  return { x: pos.x - ctx.crop.x, y: pos.y - ctx.crop.y };
}

/** A step with the arrow keys moves a node while the plan is arranged. */
function stepper(ctx: NodeContext, node: DragNode) {
  return (e: React.KeyboardEvent) => {
    if (!ctx.plan.arranging) return;
    const next = arrowStep(e, node.x, node.y);
    if (next) ctx.sendLayout(node.kind, node.id, next, true);
  };
}

/** The pieces of the room: walls, the bar, plants and the like. */
export function PlanItems({
  items,
  ctx,
  itemsFixed,
  onDeleteItem,
}: {
  items: CanvasItem[];
  ctx: NodeContext;
  /** Only tables are arranged: the pieces are part of the picture. */
  itemsFixed: boolean;
  onDeleteItem?: (itemId: string) => void;
}) {
  const movable = ctx.plan.arranging && !itemsFixed;
  return items.map((item) => {
    const key = nodeKey("item", item.id);
    const node: DragNode = { kind: "item", id: item.id, x: item.posX, y: item.posY };
    return (
      <PlanItem
        key={item.id}
        item={item}
        nodeKey={key}
        place={placeOf(ctx, "item", item.id, item.posX, item.posY)}
        size={ctx.sizeOf(item.id, item.width, item.height)}
        controls={{
          movable,
          inEditor: ctx.plan.mode === "edit",
          selected: ctx.selected === key,
          held: ctx.held === key,
          hintId: ctx.hintId,
          drag: ctx.dragHandlers(node, ctx.scale),
          resize: ctx.resizeHandlers(item, ctx.scale),
          onSelect: () => ctx.select(key),
          onStep: stepper(ctx, node),
          onRotate: () => ctx.sendLayout("item", item.id, { rotation: nextRotation(item.rotation ?? 0) }),
          onDelete: () => onDeleteItem?.(item.id),
        }}
      />
    );
  });
}

/** What the owner of the plan does with a table, each for the table it is called with. */
export interface TableCallbacks {
  venueId?: string;
  onSeat?: (tableId: string) => void;
  onMove?: (reservationId: string, targetTableId: string) => void;
  onMoveRequest?: (tableId: string) => void;
  onOpen?: (tableId: string) => void;
  onQuickStatus?: (tableId: string, status: "seated" | "attended") => void;
  onPick?: (tableId: string) => void;
  /** A tap, click or Enter on any table while the plan is looked at, which then does only this. */
  onTap?: (tableId: string) => void;
}

function tableCard(id: string, { venueId, onMoveRequest, onOpen, onQuickStatus }: TableCallbacks): TableCard {
  return {
    venueId,
    onMoveRequest: onMoveRequest ? () => onMoveRequest(id) : undefined,
    onOpen: onOpen ? () => onOpen(id) : undefined,
    onQuickStatus: onQuickStatus ? (status) => onQuickStatus(id, status) : undefined,
  };
}

function tableActions(table: CanvasTable, ctx: NodeContext, calls: TableCallbacks): TableActions {
  const key = nodeKey("table", table.id);
  return {
    select: () => ctx.select(key),
    step: stepper(ctx, { kind: "table", id: table.id, x: table.posX, y: table.posY }),
    rotate: () => ctx.sendLayout("table", table.id, { rotation: nextRotation(table.rotation ?? 0) }),
    pick: () => {
      if (!ctx.consumeDrag()) calls.onPick?.(table.id);
    },
    seat: () => calls.onSeat?.(table.id),
    move: (reservationId) => calls.onMove?.(reservationId, table.id),
    tap: calls.onTap ? () => calls.onTap?.(table.id) : undefined,
  };
}

/** The tables, each with what it is doing and the card of the party that holds it. */
export function PlanTables({
  tables,
  ctx,
  picked,
  highlight,
  calls,
}: {
  tables: CanvasTable[];
  ctx: NodeContext;
  picked: string[];
  highlight?: string[];
  calls: TableCallbacks;
}) {
  const tableNames = Object.fromEntries(tables.map((t) => [t.id, t.name]));
  return tables.map((t) => {
    const facts = tableFacts(t, ctx.plan, { selected: ctx.selected, picked, highlight });
    return (
      <PlanTable
        key={t.id}
        table={t}
        facts={facts}
        plan={ctx.plan}
        place={placeOf(ctx, "table", t.id, t.posX, t.posY)}
        held={ctx.held === facts.key}
        hintId={ctx.hintId}
        tableNames={tableNames}
        card={tableCard(t.id, calls)}
        drag={ctx.dragHandlers({ kind: "table", id: t.id, x: t.posX, y: t.posY }, ctx.scale)}
        act={tableActions(t, ctx, calls)}
      />
    );
  });
}
