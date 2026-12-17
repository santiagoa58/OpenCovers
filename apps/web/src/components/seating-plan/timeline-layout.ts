import type { Table } from "@/lib/api";
import { minutesOf, type PlanRow } from "@/lib/seating-draft";
import type { PlanMark } from "./plan-problems";

export const PX_PER_MINUTE = 1.5;
export const LANE = 44;

export interface Block {
  row: PlanRow;
  from: number;
  to: number;
  lane: number;
}

/** Parties at one table side by side in time, and one under the other where they are there at once. */
export function lay(rows: PlanRow[]): { blocks: Block[]; lanes: number } {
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

export interface TimelineLineData {
  id: string;
  name: string;
  seats: number | null;
  rows: PlanRow[];
}

/** The hours the line covers: from the hour of the first party, at least four hours, to the hour its last party ends. */
export function timelineRange(present: PlanRow[]) {
  const first = present.length ? Math.floor(Math.min(...present.map((row) => minutesOf(row.time))) / 60) * 60 : 0;
  const last = Math.max(first + 240, Math.ceil(Math.max(...present.map((row) => minutesOf(row.time) + row.stay)) / 60) * 60);
  const hours = Array.from({ length: (last - first) / 60 }, (_, i) => first + i * 60);
  return { first, hours, width: (last - first) * PX_PER_MINUTE };
}

/** One line per table, and the line for parties without one on top. */
export function timelineLines(present: PlanRow[], tables: Table[], noTable: string): TimelineLineData[] {
  const known = new Set(tables.map((table) => table.id));
  const without = present.filter((row) => !row.tables.some((id) => known.has(id)));
  return [
    // Always there: a line that came and went with a drag would move the tables under the pointer.
    { id: "", name: noTable, seats: null, rows: without },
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
}

/** The colours of a block: red for a conflict, dashed amber for a party that waits for a table, blue once edited. */
export function blockTone(mark: PlanMark | undefined, edited: boolean): string {
  if (mark === "conflict") return "border-destructive/60 bg-danger-soft text-destructive";
  if (mark === "waiting") return "border-dashed border-warning/60 bg-warning-soft text-warning";
  return edited ? "border-info/40 bg-info-soft text-info" : "bg-muted text-foreground";
}
