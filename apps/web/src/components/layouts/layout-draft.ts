import type { LayoutChanges, Table } from "@/lib/api";

/** A layout being made: what it changes, and every extra table the restaurant has, with what was edited here. */
export interface LayoutDraft {
  changes: LayoutChanges;
  extras: Table[];
}

interface Place {
  x: number;
  y: number;
  rotation: number;
}

const change = (draft: LayoutDraft, changes: Partial<LayoutChanges>): LayoutDraft => ({ ...draft, changes: { ...draft.changes, ...changes } });

/** The tables taken together with this one: those it is joined with, or itself alone. */
export const unitOf = ({ changes }: LayoutDraft, id: string): string[] => changes.joins.find((join) => join.tables.includes(id))?.tables ?? [id];

const joinsWithout = (draft: LayoutDraft, ids: string[]) => draft.changes.joins.filter((join) => !join.tables.some((id) => ids.includes(id)));

/** Closes these tables. One that was joined with others leaves them. Extra tables are taken away, not closed. */
export const closeTables = (draft: LayoutDraft, ids: string[]) => {
  const closing = ids.filter((id) => !draft.changes.extra.includes(id));
  return change(draft, { closed: [...new Set([...draft.changes.closed, ...closing])], joins: joinsWithout(draft, closing) });
};

export const openTables = (draft: LayoutDraft, ids: string[]) => change(draft, { closed: draft.changes.closed.filter((id) => !ids.includes(id)) });

/** Makes one table of these. A closed one opens, and one that was joined with others leaves them. */
export const joinTables = (draft: LayoutDraft, ids: string[], seats: number) =>
  change(draft, {
    joins: [...joinsWithout(draft, ids), { tables: ids, seats }],
    closed: draft.changes.closed.filter((id) => !ids.includes(id)),
  });

export const separate = (draft: LayoutDraft, id: string) => change(draft, { joins: joinsWithout(draft, [id]) });

export const setJoinSeats = (draft: LayoutDraft, id: string, seats: number) =>
  change(draft, { joins: draft.changes.joins.map((join) => (join.tables.includes(id) ? { ...join, seats } : join)) });

/** Puts a table somewhere else. One that is back where `home` has it is not moved. */
export function moveTable(draft: LayoutDraft, home: Table, place: Place): LayoutDraft {
  const others = draft.changes.moved.filter((moved) => moved.id !== home.id);
  const back = place.x === home.posX && place.y === home.posY && place.rotation === home.rotation;
  return change(draft, { moved: back ? others : [...others, { id: home.id, ...place }] });
}

/** Puts an extra table somewhere else. Its place is its own, so it is never one of the moves of the layout. */
export function moveExtra(draft: LayoutDraft, id: string, place: Place): LayoutDraft {
  const extras = draft.extras.map((table) => (table.id === id ? { ...table, posX: place.x, posY: place.y, rotation: place.rotation } : table));
  return { extras, changes: { ...draft.changes, moved: draft.changes.moved.filter((moved) => moved.id !== id) } };
}

/** Adds a table, or puts out one the restaurant already has. Its details are the ones given. */
export const putOut = (draft: LayoutDraft, table: Table): LayoutDraft => ({
  extras: [...draft.extras.filter((other) => other.id !== table.id), table],
  changes: { ...draft.changes, extra: [...draft.changes.extra.filter((id) => id !== table.id), table.id] },
});

export const takeAway = (draft: LayoutDraft, id: string) =>
  change(draft, {
    extra: draft.changes.extra.filter((other) => other !== id),
    joins: joinsWithout(draft, [id]),
    moved: draft.changes.moved.filter((moved) => moved.id !== id),
  });
