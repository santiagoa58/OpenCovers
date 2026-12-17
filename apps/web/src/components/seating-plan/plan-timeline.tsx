import { useEffect, useState } from "react";
import { PinIcon, TriangleAlertIcon } from "lucide-react";
import { cn } from "cn";
import { Seats } from "@/components/form-parts";
import { useT } from "@/i18n";
import type { Table } from "@/lib/api";
import { clockOf, type PlanRow } from "@/lib/seating-draft";
import { useTimeDisplay } from "@/lib/time-format";
import type { PlanMark } from "./plan-problems";
import { blockTone, lay, LANE, PX_PER_MINUTE, timelineLines, timelineRange, type Block, type TimelineLineData } from "./timeline-layout";
import { useTimelineDrag, type TimelineDrag } from "./use-timeline-drag";
import type { PlanWords } from "./words";

type BlockProps = {
  block: Block;
  lineId: string;
  /** Where the line starts, in minutes. */
  first: number;
  mark: PlanMark | undefined;
  words: PlanWords;
  disabled: boolean;
  dragging: TimelineDrag;
  onOpen: (ref: string) => void;
};

/** One party at one table: a button as long as its stay, which opens the party and can be dragged to another table. */
function TimelineBlock({ block, lineId, first, mark, words, disabled, dragging, onOpen }: BlockProps) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const { row, from, to, lane } = block;
  const { drag, live, dropped, pickUp, carry, drop, letGo } = dragging;
  const problem = mark === "conflict";
  const edited = !row.stored || row.changed.length > 0;
  const carried = drag?.active && drag.row.ref === row.ref && drag.from === lineId;
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={(event) => pickUp(event, row, lineId)}
      onPointerMove={carry}
      onPointerUp={drop}
      onPointerCancel={letGo}
      onContextMenu={(event) => live.current?.active && event.preventDefault()}
      onClick={() => {
        if (dropped.current) dropped.current = false;
        else onOpen(row.ref);
      }}
      aria-label={t(problem ? "seating.timeline.blockProblem" : "seating.timeline.block", {
        name: words.name(row.ref),
        guests: t("common.guests", {
          count: row.partySize,
        }),
        tables: row.tables.length ? words.at(row.tables) : t("seating.noTable"),
        from: displayTime(row.time),
        to: displayTime(clockOf(to)),
      })}
      className={cn(
        "absolute left-0 flex items-center gap-1.5 overflow-hidden rounded-lg border px-2 text-left text-sm outline-none select-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [-webkit-touch-callout:none]",
        blockTone(mark, edited),
        carried
          ? "pointer-events-none z-30 cursor-grabbing opacity-90 shadow-lg"
          : "cursor-grab transition-[translate] duration-base ease-move motion-reduce:transition-none",
      )}
      style={{
        // Placed by `translate`, not `left`: a new time slides the block along its line without laying the line out again.
        translate: `${(from - first) * PX_PER_MINUTE + 1}px 0`,
        width: (to - from) * PX_PER_MINUTE - 2,
        top: lane * LANE + 4,
        height: LANE - 4,
        transform: carried ? `translate(${drag.dx}px, ${drag.dy}px)` : undefined,
      }}
    >
      {problem && <TriangleAlertIcon aria-hidden="true" className="size-3.5 shrink-0" />}
      <span className="min-w-0 truncate font-medium">{words.name(row.ref)}</span>
      <span className="shrink-0 tabular-nums">{row.partySize}</span>
      {row.pinned && <PinIcon aria-hidden="true" className="size-3.5 shrink-0" />}
    </button>
  );
}

/** The hours along the top of the timeline. */
function TimelineHours({ hours }: { hours: number[] }) {
  const displayTime = useTimeDisplay();
  return (
    <div className="sticky top-0 z-20 flex border-b bg-card" aria-hidden="true">
      <div className="sticky left-0 z-10 w-26 shrink-0 border-r bg-card" />
      {hours.map((hour) => (
        <div
          key={hour}
          className="shrink-0 border-l py-1.5 pl-1.5 text-xs text-muted-foreground tabular-nums first-of-type:border-l-0"
          style={{ width: 60 * PX_PER_MINUTE }}
        >
          {displayTime(clockOf(hour))}
        </div>
      ))}
    </div>
  );
}

type LineProps = Omit<BlockProps, "block" | "lineId" | "mark"> & {
  line: TimelineLineData;
  width: number;
  marks: ReadonlyMap<string, PlanMark>;
};

/** One table over the day, with the parties at it. */
function TimelineLine({ line, width, marks, ...rest }: LineProps) {
  const { blocks, lanes } = lay(line.rows);
  const { drag, over } = rest.dragging;
  return (
    <div data-plan-table={line.id} className={cn("flex border-b last:border-b-0", over === line.id && drag?.from !== line.id && "bg-accent")}>
      <div
        className={cn(
          "sticky left-0 z-10 flex w-26 shrink-0 flex-col justify-center border-r bg-card px-2.5 py-1 text-sm",
          line.id === "" && (line.rows.length ? "text-warning" : "text-muted-foreground"),
        )}
      >
        <span className="font-semibold break-words">{line.name}</span>
        {line.seats !== null && <Seats count={line.seats} className="text-xs text-muted-foreground" />}
      </div>
      <div
        className="relative"
        style={{
          width,
          height: lanes * LANE + 4,
          backgroundImage: `repeating-linear-gradient(to right, var(--border) 0 1px, transparent 1px ${60 * PX_PER_MINUTE}px)`,
        }}
      >
        {blocks.map((block) => (
          <TimelineBlock key={block.row.ref} block={block} lineId={line.id} mark={marks.get(block.row.ref)} {...rest} />
        ))}
      </div>
    </div>
  );
}

/** Only when another part of the day is asked for does the line scroll to where it opens: an edit does not move it under somebody's hand. */
function useOpensAt(scroller: React.RefObject<HTMLElement | null>, origin: number, startAt: number, view: string) {
  // Where the line opens is worked out once for each part of the day, as it is asked for, and kept until the next.
  const left = (at: number) => Math.max(0, at - origin - 30) * PX_PER_MINUTE;
  const [opening, setOpening] = useState(() => ({ view, left: left(startAt) }));
  if (opening.view !== view) setOpening({ view, left: left(startAt) });
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = opening.left;
  }, [opening, scroller]);
}

/**
 * The room over the day: one line per table, one block per party, as long as its stay. Two parties at one table at
 * the same time are drawn one under the other, so a clash is seen where it is. A block is a button that opens the
 * party, which is also the way to change its table without dragging.
 */
export function PlanTimeline({
  rows,
  tables,
  words,
  marks,
  disabled,
  view,
  startAt,
  onOpen,
  onMove,
}: {
  rows: PlanRow[];
  tables: Table[];
  words: PlanWords;
  marks: ReadonlyMap<string, PlanMark>;
  disabled: boolean;
  /** Which part of the day the rows are: another one brings the line back to where it starts. */
  view: string;
  /** Where the line opens, in minutes: the day may be longer than the screen. */
  startAt: number;
  onOpen: (ref: string) => void;
  /** Table ids; an empty one stands for no table. */
  onMove: (row: PlanRow, from: string, to: string) => void;
}) {
  const t = useT();
  const dragging = useTimelineDrag(disabled, onMove);
  const present = rows.filter((row) => row.elsewhere !== "gone");
  const { first, hours, width } = timelineRange(present);
  useOpensAt(dragging.scroller, first, startAt, view);
  if (present.length === 0) return null;
  const lines = timelineLines(present, tables, t("seating.noTable"));

  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">{t("seating.timeline.hint")}</p>
      <section
        ref={dragging.scroller}
        aria-label={t("seating.timeline")}
        className="scroll-fade-end relative isolate max-w-full overflow-auto overscroll-x-contain rounded-xl border bg-card @5xl:max-h-[calc(100dvh-13rem)]"
      >
        <div className="relative" style={{ width: `calc(${width}px + 6.5rem)` }}>
          <TimelineHours hours={hours} />
          {lines.map((line) => (
            <TimelineLine key={line.id || "none"} {...{ line, width, marks, words, disabled, first, dragging, onOpen }} />
          ))}
        </div>
      </section>
    </div>
  );
}
