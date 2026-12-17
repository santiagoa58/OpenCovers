import type { Table } from "@/lib/api";
import { minutesOf, type PlanRow } from "@/lib/seating-draft";

/** The party is at its table at that minute: it has arrived and its visit has not ended. */
export const hereAt = (row: PlanRow, at: number) => minutesOf(row.time) <= at && at < minutesOf(row.time) + row.stay;

/** The guests at their tables at each step of the day, from `first` up to `last`. */
export function busyTimes(present: PlanRow[], first: number, last: number, step: number): { at: number; guests: number }[] {
  const times: { at: number; guests: number }[] = [];
  for (let at = first; at < last; at += step) {
    times.push({ at, guests: present.filter((row) => hereAt(row, at)).reduce((sum, row) => sum + row.partySize, 0) });
  }
  return times;
}

/** The step with the most guests, the first of them on a tie. */
export function busiestTime(times: { at: number; guests: number }[]): number | null {
  return times.reduce<{ at: number; guests: number } | null>((best, time) => (best && best.guests >= time.guests ? best : time), null)?.at ?? null;
}

/** The parties at one table at that minute, the first to arrive first. More than one is a problem of the plan. */
export function partiesAtTable(present: PlanRow[], tableId: string, at: number): PlanRow[] {
  return present.filter((row) => row.tables.includes(tableId) && hereAt(row, at)).sort((a, b) => minutesOf(a.time) - minutesOf(b.time));
}

/** The parties there at that minute that have no table of the room: they wait for one. */
export function waitingAt(present: PlanRow[], tables: Table[], at: number): PlanRow[] {
  const known = new Set(tables.map((table) => table.id));
  return present.filter((row) => hereAt(row, at) && !row.tables.some((id) => known.has(id)));
}

/**
 * The parties that need a table at another time of the day: no table of theirs is in the room when they arrive, and
 * they are not there at that minute. The first to arrive first.
 */
export function waitingElsewhere(present: PlanRow[], roomAt: (minute: number) => Table[], at: number): PlanRow[] {
  const inRoom = (row: PlanRow) => roomAt(minutesOf(row.time)).some((table) => row.tables.includes(table.id));
  return present.filter((row) => !hereAt(row, at) && !inRoom(row)).sort((a, b) => minutesOf(a.time) - minutesOf(b.time));
}

/** Of parties in the order they arrive, the first to arrive after that minute; after the last of them, the first of the day. */
export function nextAfter(rows: PlanRow[], at: number): PlanRow | null {
  return rows.find((row) => minutesOf(row.time) > at) ?? rows[0] ?? null;
}

/** The parties there at that minute at a table another party, which arrived first, already has. */
export function sharingAt(present: PlanRow[], tables: Table[], at: number): PlanRow[] {
  return tables.flatMap((table) => partiesAtTable(present, table.id, at).slice(1)).filter((row, i, all) => all.indexOf(row) === i);
}

/** The first step at or after a minute: where the time control stops for a party that arrives then. */
export const stepAtOrAfter = (minute: number, first: number, step: number) => first + Math.ceil((minute - first) / step) * step;
