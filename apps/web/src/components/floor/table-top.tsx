import { UsersIcon } from "lucide-react";
import { cn } from "cn";
import { useT } from "@/i18n";
import type { CanvasTable } from "./canvas-model";
import { NODE, TONE_CHAIR, TONE_TOP } from "./canvas-styles";
import { chairPositions, tableSize, textRoom } from "./geometry";
import type { TableFacts } from "./table-facts";

/** The outline of a table top by its shape. */
function rounding(shape: string): string {
  if (shape === "round") return "rounded-full";
  if (shape === "oval") return "rounded-[50%]";
  return "rounded-lg";
}

/** A longer name is set smaller, so more of it fits on the table. */
function nameSize(name: string): string {
  if (name.length > 12) return "text-[9px]";
  if (name.length > 7) return "text-[10px]";
  return "text-[11px]";
}

// TODO(phone): Table names are 9px, 10px or 11px by length (nameSize) and the people count is 10px, on the screen staff
// read at a glance during service. Under the 12px floor on a 390px phone; a long name is also cut to two lines.
/** A table seen from above, turned as it stands: its chairs, its top, and its name and people on the top. */
export function TableTop({
  table,
  shape,
  facts,
  view,
  moving,
}: {
  table: CanvasTable;
  shape: string;
  facts: TableFacts;
  /** The plan is only looked at, so the table shows what its party is doing. */
  view: boolean;
  moving: boolean;
}) {
  const size = tableSize(shape, table.seats);
  const rotation = table.rotation ?? 0;
  return (
    <div className={cn("absolute inset-0", facts.closedHere && "opacity-45")} style={{ transform: `rotate(${rotation}deg)` }}>
      {!facts.closedHere &&
        chairPositions(shape, table.seats, size).map((c) => (
          <div
            key={`${c.x}:${c.y}`}
            className={cn("absolute h-[15px] w-[17px] rounded-[5px] border transition-colors duration-base", TONE_CHAIR[facts.paint])}
            style={{
              left: NODE / 2 + c.x - 8.5,
              top: NODE / 2 + c.y - 7.5,
              transform: `rotate(${(Math.atan2(c.y, c.x) * 180) / Math.PI + 90}deg)`,
            }}
          />
        ))}
      <div
        className={cn(
          "absolute flex flex-col items-center justify-center border-2 text-center transition-colors duration-base group-focus-visible:ring-[3px] group-focus-visible:ring-foreground group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-background",
          "shadow-[0_1px_3px_rgb(0_0_0/0.16)]",
          rounding(shape),
          facts.closedHere ? "border-dashed border-foreground/60 bg-muted text-foreground" : TONE_TOP[facts.paint],
          facts.tappable && "group-hover:ring-2 group-hover:ring-tint/50",
          facts.seatable && "group-hover:border-tint",
          moving && facts.seatable && "border-tint ring-2 ring-tint/60 motion-safe:animate-pulse",
          (facts.pointedOut || facts.chosen) && "ring-[3px] ring-tint ring-offset-2 ring-offset-floor",
        )}
        style={{ left: NODE / 2 - size.w / 2, top: NODE / 2 - size.h / 2, width: size.w, height: size.h }}
      >
        <div className="flex flex-col items-center justify-center" style={{ transform: `rotate(${-rotation}deg)` }}>
          <TableName table={table} shape={shape} />
          {/* People, always with the icon: the party at the table, or the seats of a free one. */}
          <span aria-hidden="true" className="mt-px flex items-center justify-center gap-0.5 text-[10px] leading-none font-medium tabular-nums opacity-90">
            <UsersIcon className="size-2.5" strokeWidth={2.5} />
            {table.occupied && view ? (table.partySize ?? table.seats) : table.seats}
          </span>
          {facts.seatable && <SeatableHint table={table} />}
        </div>
      </div>
    </div>
  );
}

function TableName({ table, shape }: { table: CanvasTable; shape: string }) {
  // A long or oval table is shallow: its name gets one line.
  const oneLine = shape === "long" || shape === "oval";
  const room = textRoom(shape, tableSize(shape, table.seats), table.rotation ?? 0, 2);
  return (
    <span
      // The name is drawn upright, so on a turned table it has only the room a level line has across
      // it. A name that does not fit is cut with an ellipsis and stays whole in the tooltip.
      title={table.name}
      className={cn(
        "font-semibold leading-tight",
        nameSize(table.name),
        oneLine ? "block truncate" : "line-clamp-2 text-balance break-words",
      )}
      style={{ maxWidth: room }}
    >
      {table.name}
    </span>
  );
}

function SeatableHint({ table }: { table: CanvasTable }) {
  const tr = useT();
  return (
    <span className="sr-only">
      {table.bookable === false
        ? tr("floor.table.conflictHint")
        : tr("floor.table.seatable", { seats: tr("common.seats", { count: table.seats }) })}
    </span>
  );
}
