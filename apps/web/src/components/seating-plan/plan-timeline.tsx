import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { PinIcon, TriangleAlertIcon } from "lucide-react";
import { cn } from "cn";
import { Seats } from "@/components/form-parts";
import { useT } from "@/i18n";
import type { Table } from "@/lib/api";
import { clockOf, type PlanRow } from "@/lib/seating-draft";
import { useTimeDisplay } from "@/lib/time-format";
import type { PlanMark } from "./plan-problems";
import { showTable, showTime } from "./keep-in-view";
import { blockTone, lay, LANE, shareOf, timelineLines, type Block, type TimelineLineData } from "./timeline-layout";
import { useTimelineDrag, type TimelineDrag } from "./use-timeline-drag";
import type { PlanMoment } from "./use-plan-moment";
import type { PlanWords } from "./words";

/** The column of table names, which stays in view while the day scrolls sideways under it. */
const NAMES = "6.5rem";

type ElementRef = React.RefObject<HTMLElement | null>;

/** Where the day starts and ends on the line, in minutes. */
type Span = { first: number; last: number };

type BlockProps = {
  block: Block;
  lineId: string;
  span: Span;
  mark: PlanMark | undefined;
  selected: boolean;
  words: PlanWords;
  disabled: boolean;
  dragging: TimelineDrag;
  onPick: (ref: string) => void;
};

const percent = (share: number) => `${share * 100}%`;

/**
 * A block put at another place glides there. Only its transform moves, so the browser does not lay the line out
 * again on each frame: it starts where it was, as an offset, and the offset eases away.
 */
function useSettle(carried: boolean | undefined) {
  const block = useRef<HTMLButtonElement>(null);
  const was = useRef<number | null>(null);
  useLayoutEffect(() => {
    const node = block.current;
    if (!node) return;
    const before = was.current;
    was.current = node.offsetLeft;
    const still = before === null || before === node.offsetLeft;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (still || calm || carried || typeof node.animate !== "function") return;
    node.animate(
      [{ transform: `translateX(${before - node.offsetLeft}px)` }, { transform: "translateX(0)" }],
      { duration: 200, easing: "cubic-bezier(0.65, 0, 0.35, 1)" },
    );
  });
  return block;
}

/** One party at one table: a button as long as its visit, which picks the party out and can be dragged to another table. */
function TimelineBlock({ block, lineId, span, mark, selected, words, disabled, dragging, onPick }: BlockProps) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const { row, from, to, lane } = block;
  const { drag, live, dropped, pickUp, carry, drop, letGo } = dragging;
  const problem = mark === "conflict";
  const edited = !row.stored || row.changed.length > 0;
  const carried = drag?.active && drag.row.ref === row.ref && drag.from === lineId;
  const settle = useSettle(carried);
  return (
    <button
      ref={settle}
      type="button"
      disabled={disabled}
      data-plan-party={row.ref}
      aria-pressed={selected}
      onPointerDown={(event) => pickUp(event, row, lineId)}
      onPointerMove={carry}
      onPointerUp={drop}
      onPointerCancel={letGo}
      onContextMenu={(event) => live.current?.active && event.preventDefault()}
      onClick={() => {
        if (dropped.current) dropped.current = false;
        else onPick(row.ref);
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
        "absolute flex items-center gap-1.5 overflow-hidden rounded-lg border px-2 text-left text-sm outline-none select-none hover:brightness-95 focus-visible:ring-[3px] focus-visible:ring-ring/50 [-webkit-touch-callout:none]",
        blockTone(mark, edited),
        selected && "z-[6] ring-[3px] ring-tint ring-offset-1 ring-offset-card",
        carried
          ? "pointer-events-none z-30 cursor-grabbing opacity-90 shadow-lg"
          : "cursor-grab",
      )}
      style={{
        left: `calc(${percent(shareOf(from, span.first, span.last))} + 1px)`,
        width: `calc(${percent((to - from) / (span.last - span.first))} - 2px)`,
        top: lane * LANE + 4,
        height: LANE - 4,
        transform: carried ? `translate(${drag.dx}px, ${drag.dy}px)` : undefined,
      }}
    >
      {problem && <TriangleAlertIcon aria-hidden="true" className="size-3.5 shrink-0" />}
      {/* TODO(a11y): the name is cut with truncate and the block has no title, so on a short visit or a narrow
          phone screen the guest count is all that shows and the name is only in the button's aria-label. Give the
          block a title with the name, or show the name outside it. */}
      <span className="min-w-0 truncate font-medium">{words.name(row.ref)}</span>
      <span className="shrink-0 tabular-nums">{row.partySize}</span>
      {row.pinned && <PinIcon aria-hidden="true" className="size-3.5 shrink-0" />}
    </button>
  );
}

/** The hours along the top of the line. */
function TimelineHours({ hours }: { hours: number[] }) {
  const displayTime = useTimeDisplay();
  return (
    <div data-timeline-hours="" className="sticky top-0 z-20 flex border-b bg-card" aria-hidden="true">
      <div className="sticky left-0 z-10 shrink-0 border-r bg-card" style={{ width: NAMES }} />
      <div className="flex flex-1">
        {hours.map((hour) => (
          <div
            key={hour}
            className="min-w-0 border-l py-1.5 pl-1.5 text-xs text-muted-foreground tabular-nums first-of-type:border-l-0"
            style={{ width: percent(1 / hours.length) }}
          >
            {displayTime(clockOf(hour))}
          </div>
        ))}
      </div>
    </div>
  );
}

type LineProps = Omit<BlockProps, "block" | "lineId" | "mark" | "selected"> & {
  line: TimelineLineData;
  hours: number;
  marks: ReadonlyMap<string, PlanMark>;
  chosen: string | null;
  pointed: boolean;
};

/** One table over the day, with the parties at it. */
function TimelineLine({ line, hours, marks, chosen, pointed, ...rest }: LineProps) {
  const { blocks, lanes } = lay(line.rows);
  const { drag, over } = rest.dragging;
  return (
    <div
      data-plan-table={line.id}
      data-pointed={pointed ? "" : undefined}
      className={cn("flex border-b last:border-b-0", pointed && "bg-tint/10", over === line.id && drag?.from !== line.id && "bg-accent")}
    >
      <div
        className={cn(
          "sticky left-0 z-10 flex shrink-0 flex-col justify-center border-r bg-card px-2.5 py-1 text-sm",
          pointed && "shadow-[inset_3px_0_0_var(--tint)]",
          line.id === "" && (line.rows.length ? "text-warning" : "text-muted-foreground"),
        )}
        style={{ width: NAMES }}
      >
        <span className="font-semibold break-words">{line.name}</span>
        {line.seats !== null && <Seats count={line.seats} className="text-xs text-muted-foreground" />}
      </div>
      <div
        className="relative flex-1"
        style={{
          height: lanes * LANE + 4,
          backgroundImage: "linear-gradient(to right, var(--border) 1px, transparent 1px)",
          backgroundSize: `${percent(1 / hours)} 100%`,
        }}
      >
        {blocks.map((block) => (
          <TimelineBlock
            key={block.row.ref}
            block={block}
            lineId={line.id}
            mark={marks.get(block.row.ref)}
            selected={chosen === block.row.ref}
            {...rest}
          />
        ))}
      </div>
    </div>
  );
}

/** Only when another part of the day is asked for does the line scroll to where it opens: an edit does not move it under somebody's hand. */
function useOpensAt(scroller: React.RefObject<HTMLElement | null>, span: Span, startAt: number, view: string) {
  // Where the line opens is worked out once for each part of the day, as it is asked for, and kept until the next.
  const share = (at: number) => Math.max(0, shareOf(at - 30, span.first, span.last));
  const [opening, setOpening] = useState(() => ({ view, share: share(startAt) }));
  if (opening.view !== view) setOpening({ view, share: share(startAt) });
  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollLeft = opening.share * element.scrollWidth;
  }, [opening, scroller]);
}

/**
 * The time and the table picked out elsewhere come into view inside the schedule, if they are not already: the line
 * of the time sideways, the line of the table up or down. Only the schedule scrolls, never the page around it.
 */
function useKeepInView(scroller: ElementRef, marker: ElementRef, at: number, table: string | null) {
  const last = useRef({ at, table });
  useEffect(() => {
    const element = scroller.current;
    const seen = last.current;
    last.current = { at, table };
    if (!element) return;
    if (seen.at !== at && marker.current) showTime(element, marker.current);
    if (seen.table !== table && table) showTable(element, table);
  }, [scroller, marker, at, table]);
}

/**
 * The room over the day: one line per table, one block per party, as long as its visit, and a line at the time the
 * room shows. Two parties at one table at the same time are drawn one under the other, so a clash is seen where it is.
 * The day spreads over the width there is, and scrolls sideways only when it does not fit; the hours and the tables
 * stay in view while it scrolls.
 */
export function PlanTimeline({
  moment,
  tables,
  words,
  marks,
  disabled,
  view,
  startAt,
  onMove,
}: {
  moment: PlanMoment;
  tables: Table[];
  words: PlanWords;
  marks: ReadonlyMap<string, PlanMark>;
  disabled: boolean;
  /** Which part of the day the rows are: another one brings the line back to where it starts. */
  view: string;
  /** Where the line opens, in minutes: the day may be longer than the screen. */
  startAt: number;
  /** Table ids; an empty one stands for no table. */
  onMove: (row: PlanRow, from: string, to: string) => void;
}) {
  const t = useT();
  const dragging = useTimelineDrag(disabled, onMove);
  const { present, range, at } = moment;
  const span = { first: range.first, last: range.last };
  useOpensAt(dragging.scroller, span, startAt, view);
  const marker = useRef<HTMLDivElement>(null);
  useKeepInView(dragging.scroller, marker, at, moment.table);
  if (present.length === 0) return null;
  const lines = timelineLines(present, tables, moment.roomAt, t("seating.noTable"));
  const hours = range.hours.length;

  return (
    <section
      ref={dragging.scroller}
      aria-label={t("seating.timeline")}
      className="scroll-fade-end relative isolate max-h-[max(20rem,calc(100dvh-16rem))] max-w-full overflow-auto overscroll-contain rounded-xl border bg-card"
    >
      <div className="relative" style={{ width: `max(100%, calc(${range.width}px + ${NAMES}))` }}>
        {/* Drawn first, so the parties lie over the line and the hours and the tables cover it while they scroll. */}
        <div
          ref={marker}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 bottom-0 w-0.5 -translate-x-1/2 bg-tint"
          style={{ left: `calc(${NAMES} + (100% - ${NAMES}) * ${shareOf(at, span.first, span.last)})` }}
        />
        <TimelineHours hours={range.hours} />
        {lines.map((line) => (
          <TimelineLine
            key={line.id || "none"}
            {...{ line, hours, marks, words, disabled, span, dragging }}
            chosen={moment.selected}
            pointed={line.id !== "" && line.id === moment.table}
            onPick={moment.pickParty}
          />
        ))}
      </div>
    </section>
  );
}
