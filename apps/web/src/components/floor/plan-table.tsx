import { cn } from "cn";
import { useT } from "@/i18n";
import { useTimeDisplay } from "@/lib/time-format";
import type { CanvasTable, Point } from "./canvas-model";
import { HELD, NODE } from "./canvas-styles";
import { FloorTableCard } from "./floor-table-card";
import { shapeOf } from "./geometry";
import { RotateHandle } from "./node-handles";
import type { PlanState, TableFacts } from "./table-facts";
import { focusable, tableLabel, tableRole } from "./table-label";
import { TableMarks } from "./table-marks";
import { TableTop } from "./table-top";
import type { PointerHandlers } from "./use-plan-gestures";

/** What is done with a table on this plan. Each one is for this table already. */
export interface TableActions {
  select: () => void;
  step: (e: React.KeyboardEvent) => void;
  rotate: () => void;
  pick?: () => void;
  seat?: () => void;
  /** A reservation dropped on this table. */
  move?: (reservationId: string) => void;
}

/** The reservation card on a table a party holds, and what it offers. */
export interface TableCard {
  venueId?: string;
  onMoveRequest?: () => void;
  onOpen?: () => void;
  onQuickStatus?: (status: "seated" | "attended") => void;
}

/** What the tone of a table says to tests and styles: only while the plan is looked at. */
function dataTone(facts: TableFacts, plan: PlanState): string | undefined {
  if (plan.mode !== "view") return undefined;
  return facts.closedHere ? "closed" : facts.tone;
}

/** Enter or Space on a table: arrange it with the arrows, or pick or seat it. */
function keyHandler(facts: TableFacts, plan: PlanState, act: TableActions) {
  if (plan.arranging) return act.step;
  if (!facts.seatable && !plan.picking) return undefined;
  return (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (plan.picking) act.pick?.();
      else act.seat?.();
    }
  };
}

/** The keyboard, pointer and drag-and-drop handlers of a table node. */
function tableEvents(table: CanvasTable, facts: TableFacts, plan: PlanState, act: TableActions) {
  return {
    onFocus: plan.arranging ? (e: React.FocusEvent) => e.target === e.currentTarget && act.select() : undefined,
    onKeyDown: keyHandler(facts, plan, act),
    onDragStart: facts.movableInView
      ? (e: React.DragEvent) => {
          e.dataTransfer.setData("text/plain", table.reservationId ?? table.id);
          e.dataTransfer.effectAllowed = "move";
        }
      : undefined,
    onDragOver: (e: React.DragEvent) => {
      if (facts.seatable) e.preventDefault();
    },
    onDrop: (e: React.DragEvent) => {
      if (!facts.seatable) return;
      e.preventDefault();
      const reservationId = e.dataTransfer.getData("text/plain");
      if (reservationId) act.move?.(reservationId);
    },
    onClick: () => {
      if (plan.picking) act.pick?.();
      else if (facts.seatable) act.seat?.();
    },
  };
}

/** A table on the plan: drawn by its state, with the reservation card of the party that holds it. */
export function PlanTable({
  table,
  facts,
  plan,
  place,
  held,
  hintId,
  tableNames,
  card,
  drag,
  act,
}: {
  table: CanvasTable;
  facts: TableFacts;
  plan: PlanState;
  /** Where it is drawn on the canvas, the crop of the plan taken off. */
  place: Point;
  held: boolean;
  hintId: string;
  tableNames: Record<string, string>;
  card: TableCard;
  drag: PointerHandlers;
  act: TableActions;
}) {
  const tr = useT();
  const displayTime = useTimeDisplay();
  const view = plan.mode === "view";
  return (
    <FloorTableCard
      venueId={card.venueId}
      table={table}
      tableNames={tableNames}
      enabled={Boolean(facts.movableInView) && !plan.moving}
      onMoveRequest={card.onMoveRequest}
      onOpen={card.onOpen}
      onQuickStatus={card.onQuickStatus}
    >
      {/* biome-ignore lint/a11y: The canvas node is a pointer drag handle and a named group moved with the arrow keys while the floor is arranged, and a keyboard-operable table target in view mode; role and label depend on mode. */}
      <div
        data-node={facts.key}
        data-held={held ? "" : undefined}
        data-selected={facts.chosen ? "" : undefined}
        style={{ left: place.x, top: place.y, width: NODE, height: NODE }}
        className={cn(
          "group absolute select-none outline-none",
          plan.arranging
            ? "cursor-move touch-none transition-[opacity,scale,filter] duration-150 motion-reduce:transition-none"
            : "transition-opacity",
          facts.tappable && "cursor-pointer",
          held && HELD,
          plan.moving && table.occupied && "pointer-events-none opacity-40",
        )}
        data-tone={dataTone(facts, plan)}
        role={tableRole(facts, plan)}
        tabIndex={focusable(facts, plan) ? 0 : undefined}
        aria-pressed={plan.picking ? facts.chosen : undefined}
        aria-describedby={plan.arranging ? hintId : undefined}
        aria-label={tableLabel(table, facts, plan, { tr, displayTime, tableNames })}
        draggable={facts.movableInView}
        {...tableEvents(table, facts, plan, act)}
        {...drag}
        data-highlighted={facts.pointedOut ? "" : undefined}
      >
        <TableTop table={table} shape={shapeOf(table.shape)} facts={facts} view={view} moving={plan.moving} />
        <TableMarks table={table} facts={facts} view={view} />
        {plan.arranging && facts.chosen && <RotateHandle name={table.name} onRotate={act.rotate} />}
      </div>
    </FloorTableCard>
  );
}
