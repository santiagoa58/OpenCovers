import { cn } from "cn";
import { FLOOR_ITEM_TYPES } from "@/lib/floor-item-types";
import type { CanvasItem, Point, Size } from "./canvas-model";
import { HELD } from "./canvas-styles";
import { FloorItemShape } from "./floor-item-shape";
import { ItemHandles } from "./node-handles";
import type { PointerHandlers } from "./use-plan-gestures";

/** What a piece of the room can do on this plan, and what is done with it. */
export interface ItemControls {
  /** It can be dragged, turned and stepped with the keys. */
  movable: boolean;
  /** The plan is the editor's: a piece that is not arranged is named by its drawing. */
  inEditor: boolean;
  selected: boolean;
  held: boolean;
  hintId: string;
  drag: PointerHandlers;
  resize: PointerHandlers;
  onSelect: () => void;
  onStep: (e: React.KeyboardEvent) => void;
  onRotate: () => void;
  onDelete: () => void;
}

/** A piece of the room, such as a wall, the bar or a plant, where it stands on the plan. */
export function PlanItem({
  item,
  nodeKey,
  place,
  size,
  controls: c,
}: {
  item: CanvasItem;
  nodeKey: string;
  /** Where it is drawn on the canvas, the crop of the plan taken off. */
  place: Point;
  size: Size;
  controls: ItemControls;
}) {
  const name = FLOOR_ITEM_TYPES[item.type]?.label ?? item.type;
  // The two handles of a small piece would cover it, so they stand above it where the plan has the room.
  const above = Math.min(size.w, size.h) < 48 && place.y >= 24 && "-top-6";
  return (
    // biome-ignore lint/a11y: While the floor is arranged a piece is a named group that takes the focus, so the arrow keys can move it and its handles have a subject.
    <div
      data-node={nodeKey}
      data-held={c.held ? "" : undefined}
      data-selected={c.movable && c.selected ? "" : undefined}
      style={{ left: place.x, top: place.y, width: size.w, height: size.h }}
      className={cn(
        "absolute select-none rounded-sm outline-none",
        c.movable && [
          "cursor-move touch-none transition-[scale,filter] duration-150 motion-reduce:transition-none",
          "focus-visible:ring-[3px] focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-floor",
          c.selected && "z-[5] ring-2 ring-tint ring-offset-2 ring-offset-floor",
          c.held && HELD,
        ],
      )}
      {...(c.movable ? { role: "group", tabIndex: 0, "aria-label": name, "aria-describedby": c.hintId } : {})}
      onFocus={c.movable ? (e) => e.target === e.currentTarget && c.onSelect() : undefined}
      onKeyDown={c.onStep}
      onPointerDown={(e) => c.movable && c.drag.onPointerDown(e)}
      onPointerMove={c.drag.onPointerMove}
      onPointerUp={c.drag.onPointerUp}
      onPointerCancel={c.drag.onPointerCancel}
    >
      {/* The drawing itself is decoration. In the editor the piece is named: by its group while it is arranged, by the drawing while it is only looked at. */}
      <div
        className="absolute inset-0"
        style={{ transform: `rotate(${item.rotation ?? 0}deg)` }}
        {...(c.inEditor && !c.movable ? { role: "img", "aria-label": name } : {})}
      >
        <FloorItemShape type={item.type} />
      </div>
      {c.movable && c.selected && (
        <ItemHandles
          name={name}
          above={above}
          resizeTop={Math.max(size.h - 8, 20)}
          resize={c.resize}
          onRotate={c.onRotate}
          onDelete={c.onDelete}
        />
      )}
    </div>
  );
}
