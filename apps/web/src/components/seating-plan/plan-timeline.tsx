import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { PinIcon, TriangleAlertIcon } from "lucide-react";
import { cn } from "cn";
import { Seats } from "@/components/form-parts";
import { useT } from "@/i18n";
import type { Table } from "@/lib/api";
import { clockOf, minutesOf, type PlanRow } from "@/lib/seating-draft";
import { useTimeDisplay } from "@/lib/time-format";
import type { PlanMark } from "./use-plan";
import type { PlanWords } from "./words";

const PX_PER_MINUTE = 1.5;
const LANE = 44;
/** A mouse drags as soon as it moves this far; a finger has to rest first, because moving it scrolls. */
const DRAG_PX = 6;
const HOLD_MS = 350;

interface Block {
  row: PlanRow;
  from: number;
  to: number;
  lane: number;
}

/** Parties at one table side by side in time, and one under the other where they are there at once. */
function lay(rows: PlanRow[]): { blocks: Block[]; lanes: number } {
  const ends: number[] = [];
  const blocks = rows
    .map((row) => ({
      row,
      from: minutesOf(row.time),
      to: minutesOf(row.time) + row.stay,
    }))
    .sort((a, b) => a.from - b.from)
    .map((block) => {
      const free = ends.findIndex((end) => end <= block.from);
      const lane = free === -1 ? ends.length : free;
      ends[lane] = block.to;
      return { ...block, lane };
    });
  return { blocks, lanes: Math.max(1, ends.length) };
}

interface Drag {
  row: PlanRow;
  /** The table the block was picked up from, "" for the parties without one. */
  from: string;
  pointer: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  active: boolean;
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
  const displayTime = useTimeDisplay();
  const scroller = useRef<HTMLElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const live = useRef<Drag | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The click the browser sends after a drop is part of the drag, not a tap on the party.
  const dropped = useRef(false);

  const show = (next: Drag | null) => {
    live.current = next;
    setDrag(next);
    if (!next) setOver(null);
  };
  useEffect(() => {
    const element = scroller.current;
    // Only a listener that is not passive can keep the page still under a finger that carries a block.
    const still = (event: TouchEvent) => {
      if (live.current?.active) event.preventDefault();
    };
    element?.addEventListener("touchmove", still, { passive: false });
    return () => {
      element?.removeEventListener("touchmove", still);
      if (hold.current) clearTimeout(hold.current);
    };
  }, []);

  const present = rows.filter((row) => row.elsewhere !== "gone");
  const origin = present.length ? Math.floor(Math.min(...present.map((row) => minutesOf(row.time))) / 60) * 60 : 0;
  // Only when another part of the day is asked for: an edit does not move the line under somebody's hand.
  const opening = useRef({ origin, startAt });
  opening.current = { origin, startAt };
  useEffect(() => {
    void view;
    const { origin: from, startAt: at } = opening.current;
    if (scroller.current) scroller.current.scrollLeft = Math.max(0, at - from - 30) * PX_PER_MINUTE;
  }, [view]);
  if (present.length === 0) return null;
  const first = origin;
  const last = Math.max(first + 240, Math.ceil(Math.max(...present.map((row) => minutesOf(row.time) + row.stay)) / 60) * 60);
  const hours = Array.from({ length: (last - first) / 60 }, (_, i) => first + i * 60);
  const width = (last - first) * PX_PER_MINUTE;
  const known = new Set(tables.map((table) => table.id));
  const without = present.filter((row) => !row.tables.some((id) => known.has(id)));
  const lines = [
    // Always there: a line that came and went with a drag would move the tables under the pointer.
    { id: "", name: t("seating.noTable"), seats: null, rows: without },
    // An extra table is in the room only with some floor layouts, so its line is here while a party is at it.
    ...tables
      .filter((table) => !table.layoutOnly || present.some((row) => row.tables.includes(table.id)))
      .sort((a, b) => a.zone.localeCompare(b.zone) || a.name.localeCompare(b.name, undefined, { numeric: true }))
      .map((table) => ({
        id: table.id,
        name: table.name,
        seats: table.seats,
        rows: present.filter((row) => row.tables.includes(table.id)),
      })),
  ];

  const tableUnder = (event: ReactPointerEvent) =>
    document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-plan-table]")?.dataset.planTable ?? null;

  function pickUp(event: ReactPointerEvent<HTMLButtonElement>, row: PlanRow, from: string) {
    dropped.current = false;
    if (disabled || event.button !== 0) return;
    const start: Drag = {
      row,
      from,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      dx: 0,
      dy: 0,
      active: false,
    };
    live.current = start;
    if (event.pointerType === "touch") {
      const block = event.currentTarget;
      hold.current = setTimeout(() => {
        if (live.current !== start) return;
        block.setPointerCapture(start.pointer);
        show({ ...start, active: true });
      }, HOLD_MS);
    }
  }
  function carry(event: ReactPointerEvent<HTMLButtonElement>) {
    const now = live.current;
    if (!now || now.pointer !== event.pointerId) return;
    const dx = event.clientX - now.x;
    const dy = event.clientY - now.y;
    if (!now.active) {
      if (Math.hypot(dx, dy) < DRAG_PX) return;
      if (event.pointerType === "touch") {
        // The finger moved before it rested: it scrolls.
        letGo();
        return;
      }
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    show({ ...now, dx, dy, active: true });
    setOver(tableUnder(event));
  }
  function letGo() {
    if (hold.current) clearTimeout(hold.current);
    show(null);
  }
  function drop(event: ReactPointerEvent<HTMLButtonElement>) {
    const now = live.current;
    const to = now?.active ? tableUnder(event) : null;
    letGo();
    if (!now?.active) return;
    dropped.current = true;
    // A party that is already at its table cannot be left without one.
    if (to !== null && to !== now.from && !(to === "" && now.row.seated)) onMove(now.row, now.from, to);
  }

  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">{t("seating.timeline.hint")}</p>
      <section
        ref={scroller}
        aria-label={t("seating.timeline")}
        className="relative isolate max-w-full overflow-auto overscroll-x-contain rounded-xl border bg-card @5xl:max-h-[calc(100dvh-13rem)]"
      >
        <div className="relative" style={{ width: `calc(${width}px + 6.5rem)` }}>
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
          {lines.map((line) => {
            const { blocks, lanes } = lay(line.rows);
            return (
              <div
                key={line.id || "none"}
                data-plan-table={line.id}
                className={cn("flex border-b last:border-b-0", over === line.id && drag?.from !== line.id && "bg-accent")}
              >
                <div
                  className={cn(
                    "sticky left-0 z-10 flex w-26 shrink-0 flex-col justify-center border-r bg-card px-2.5 py-1 text-sm",
                    line.id === "" && (without.length ? "text-warning" : "text-muted-foreground"),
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
                  {blocks.map(({ row, from, to, lane }) => {
                    const problem = marks.get(row.ref) === "conflict";
                    const waiting = marks.get(row.ref) === "waiting";
                    const edited = !row.stored || row.changed.length > 0;
                    const carried = drag?.active && drag.row.ref === row.ref && drag.from === line.id;
                    return (
                      <button
                        key={row.ref}
                        type="button"
                        disabled={disabled}
                        onPointerDown={(event) => pickUp(event, row, line.id)}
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
                          "absolute flex items-center gap-1.5 overflow-hidden rounded-lg border px-2 text-left text-sm outline-none select-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [-webkit-touch-callout:none]",
                          problem
                            ? "border-destructive/60 bg-danger-soft text-destructive"
                            : waiting
                              ? "border-dashed border-warning/60 bg-warning-soft text-warning"
                              : edited
                                ? "border-info/40 bg-info-soft text-info"
                                : "bg-muted text-foreground",
                          carried
                            ? "pointer-events-none z-30 cursor-grabbing opacity-90 shadow-lg"
                            : "cursor-grab transition-[left,width] duration-200 motion-reduce:transition-none",
                        )}
                        style={{
                          left: (from - first) * PX_PER_MINUTE + 1,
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
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
