import type { CSSProperties, ReactNode } from "react";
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
  const box = { left: place.x, top: place.y, width: size.w, height: size.h };
  const drawing = (
    // The drawing itself is decoration. In the editor the piece is named: by its group while it is arranged, by the drawing while it is only looked at.
    <div
      className="absolute inset-0"
      style={{ transform: `rotate(${item.rotation ?? 0}deg)` }}
      {...(c.inEditor && !c.movable ? { role: "img", "aria-label": name } : {})}
    >
      <FloorItemShape type={item.type} />
    </div>
  );
  if (c.movable) {
    return (
      <MovableItem name={name} nodeKey={nodeKey} box={box} place={place} size={size} controls={c}>
        {drawing}
      </MovableItem>
    );
  }
  return (
    <div data-node={nodeKey} data-held={c.held ? "" : undefined} style={box} className="absolute select-none rounded-sm outline-none">
      {drawing}
    </div>
  );
}

/**
 * A piece while the floor is arranged: a named group that takes the focus, so the arrow keys can move it and its
 * handles have a subject. It is dragged by the pointer and turned or removed with its handles once selected.
 */
function MovableItem({
  name,
  nodeKey,
  box,
  place,
  size,
  controls: c,
  children,
}: {
  name: string;
  nodeKey: string;
  box: CSSProperties;
  place: Point;
  size: Size;
  controls: ItemControls;
  children: ReactNode;
}) {
  // The two handles of a small piece would cover it, so they stand above it where the plan has the room.
  const above = Math.min(size.w, size.h) < 48 && place.y >= 24 && "-top-6";
  return (
    <fieldset
      // biome-ignore lint/a11y/noNoninteractiveTabindex: ARIA has no role for a piece that is moved with the keys; a group that takes the focus is what the arrow keys and the hint are about, and its handles sit inside it, so it cannot be a button.
      tabIndex={0}
      aria-label={name}
      aria-describedby={c.hintId}
      data-node={nodeKey}
      data-held={c.held ? "" : undefined}
      data-selected={c.selected ? "" : undefined}
      style={box}
      className={cn(
        "absolute select-none rounded-sm outline-none",
        "cursor-move touch-none transition-[scale,filter] duration-150 motion-reduce:transition-none",
        "focus-visible:ring-[3px] focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-floor",
        c.selected && "z-[5] ring-2 ring-tint ring-offset-2 ring-offset-floor",
        c.held && HELD,
      )}
      onFocus={(e) => e.target === e.currentTarget && c.onSelect()}
      onKeyDown={c.onStep}
      onPointerDown={c.drag.onPointerDown}
      onPointerMove={c.drag.onPointerMove}
      onPointerUp={c.drag.onPointerUp}
      onPointerCancel={c.drag.onPointerCancel}
    >
      {children}
      {c.selected && (
        <ItemHandles
          name={name}
          above={above}
          resizeTop={Math.max(size.h - 8, 20)}
          resize={c.resize}
          onRotate={c.onRotate}
          onDelete={c.onDelete}
        />
      )}
    </fieldset>
  );
}
