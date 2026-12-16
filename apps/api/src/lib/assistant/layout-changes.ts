import type { LayoutChanges } from "../layout-room";
import type { LayoutsView } from "../layouts";

/** Helpers to compare and name the changes a layout makes to the floor plan. */

export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const find = <T extends { id: string; name: string }>(rows: T[], ref: string) => rows.find((row) => row.id === ref) ?? rows.find((row) => same(row.name, ref));
export const without = (from: string[], gone: string[]) => from.filter((id) => !gone.includes(id));
export const quoted = (names: string[]) => names.map((name) => JSON.stringify(name)).join(", ");

/** Changes in one order, so that two of them can be compared. */
export const inOrder = ({ closed, extra, joins, moved }: LayoutChanges): LayoutChanges => ({
  closed: [...new Set(closed)].sort(),
  extra: [...new Set(extra)].sort(),
  joins: joins.map((join) => ({ tables: [...join.tables].sort(), seats: join.seats })).sort((a, b) => a.tables[0].localeCompare(b.tables[0])),
  moved: moved.map(({ id, x, y, rotation }) => ({ id, x, y, rotation })).sort((a, b) => a.id.localeCompare(b.id)),
});
export const sameChanges = (a: LayoutChanges, b: LayoutChanges) => JSON.stringify(inOrder(a)) === JSON.stringify(inOrder(b));

/** Everything a person could tell two views apart by. Who chose something, and since when it is on, is not. */
export function contentOf({ layouts, schedules, extraTables, choices }: LayoutsView): string {
  const now = new Date().toISOString();
  const chosen = choices.map(({ layoutId, changes, startsAt, endsAt }) =>
    JSON.stringify([layoutId, changes && inOrder(changes), startsAt > now ? startsAt : null, endsAt]),
  );
  return JSON.stringify([
    layouts.map(({ id, name, changes }) => [id, name, inOrder(changes)]),
    schedules.map(({ id, layoutId, from, until, days, start, end }) => [id, layoutId, from, until, [...days].sort(), start, end]),
    extraTables.map(({ id, name, seats, zone, shape, posX, posY, rotation }) => [id, name, seats, zone, shape, posX, posY, rotation]),
    [...new Set(chosen)].sort(),
  ]);
}
