import { NO_CHANGES, tidyChanges, type LayoutChanges } from "../layout-room";
import { find, inOrder, quoted, without } from "./layout-changes";
import type { TableChanges } from "./layout-inputs";
import { refuse, type ExtraTable, type Refusal, type TableRow } from "./layout-types";
import { freePlace, tableCode } from "./setup-helpers";

type Added = NonNullable<TableChanges["add"]>[number];
export type WithTables = { ok: true; changes: LayoutChanges; extraTables: ExtraTable[] } | Refusal;

/** The extra table that `wanted` asks for, which takes the place and the look of a table of the layouts when it has the name of one. */
function extraTableFor({ name, seats, zone, shape, x, y }: Added, tables: TableRow[], added: ExtraTable[]): ExtraTable | Refusal {
  if (find(added, name)) return refuse("table_name_taken", `Two extra tables are named ${quoted([name])}. Give each its own name.`);
  const twin = find(tables, name);
  if (twin && !twin.layoutOnly) return refuse("table_name_taken", `The normal floor plan already has a table named ${quoted([name])}. Give the extra table another name.`);
  const all = [...tables, ...added];
  const free = freePlace(all);
  return {
    id: twin?.id ?? tableCode(name, all.map((table) => table.id)),
    name: twin?.name ?? name,
    seats,
    zone: zone ?? twin?.zone ?? "",
    shape: shape ?? twin?.shape ?? "round",
    posX: x ?? twin?.posX ?? free.x,
    posY: y ?? twin?.posY ?? free.y,
    rotation: twin?.rotation ?? 0,
  };
}

function newTables(asked: TableChanges, tables: TableRow[]): { ok: true; added: ExtraTable[] } | Refusal {
  const added: ExtraTable[] = [];
  for (const wanted of asked.add ?? []) {
    const table = extraTableFor(wanted, tables, added);
    if ("ok" in table) return table;
    added.push(table);
  }
  return { ok: true, added };
}

/** The tables the person named, as ids; what no table answers to goes to `unknown`. */
function idsOf(room: TableRow[], unknown: string[], refs: string[] = []): string[] {
  return refs.flatMap((ref) => {
    const table = find(room, ref);
    if (!table) unknown.push(ref);
    return table ? [table.id] : [];
  });
}

interface NamedTables {
  close: string[];
  open: string[];
  separate: string[];
  joins: { tables: string[]; seats?: number }[];
  moves: { id: string; x: number; y: number; rotation?: number }[];
  unknown: string[];
}

function namedTables(room: TableRow[], asked: TableChanges): NamedTables {
  const unknown: string[] = [];
  const close = idsOf(room, unknown, asked.close);
  const open = idsOf(room, unknown, asked.open);
  const separate = idsOf(room, unknown, asked.separate);
  const joins = (asked.join ?? []).map((join) => ({ tables: [...new Set(idsOf(room, unknown, join.tables))], seats: join.seats }));
  const moves = (asked.move ?? []).map((move) => ({ ...move, id: idsOf(room, unknown, [move.table])[0] }));
  return { close, open, separate, joins, moves, unknown };
}

/** What the person asked cannot be: a table both closed and in use, or a join that is not one. */
function contradiction(named: NamedTables, added: ExtraTable[], names: Map<string, TableRow>): Refusal | undefined {
  const both = named.close.filter((id) => named.open.includes(id) || added.some((table) => table.id === id));
  if (both.length) return refuse("invalid_request", `Both closed and in use: ${quoted(both.map((id) => names.get(id)?.name ?? id))}. Send each table once.`);
  const joined = named.joins.flatMap((join) => join.tables);
  if (new Set(joined).size !== joined.length || named.joins.some((join) => join.tables.length < 2)) {
    return refuse("invalid_request", "Each join takes two tables or more, and a table can be in one join only.");
  }
  return undefined;
}

interface Room {
  base: LayoutChanges;
  named: NamedTables;
  added: ExtraTable[];
  rows: Map<string, TableRow>;
  all: TableRow[];
}

/** `base` with the closing and opening of tables applied: which are closed, and which extra tables are in the room. */
function closedAndExtra({ base, named, added, rows }: Room) {
  const isExtra = (id: string) => rows.get(id)?.layoutOnly === true;
  const extra = without([...new Set([...base.extra, ...added.map((table) => table.id), ...named.open.filter(isExtra)])], named.close);
  const closed = without([...new Set([...base.closed, ...named.close.filter((id) => !isExtra(id))])], named.open);
  return { extra, closed };
}

function joinsOf({ base, named, rows }: Room, usable: TableRow[]) {
  const apart = [...named.separate, ...named.joins.flatMap((join) => join.tables)];
  const kept = base.joins.filter((join) => !join.tables.some((id) => apart.includes(id)));
  return [
    // A join loses the tables that close, and its seats with them.
    ...tidyChanges({ ...NO_CHANGES, joins: kept }, usable).joins,
    ...named.joins.map((join) => ({ tables: join.tables, seats: join.seats ?? join.tables.reduce((sum, id) => sum + (rows.get(id)?.seats ?? 0), 0) })),
  ];
}

function movedOf({ base, named, rows }: Room, extra: string[]) {
  const moved = new Map(base.moved.map((place) => [place.id, place]));
  for (const { id, x, y, rotation } of named.moves) moved.set(id, { id, x, y, rotation: rotation ?? moved.get(id)?.rotation ?? rows.get(id)?.rotation ?? 0 });
  return [...moved.values()].filter((place) => {
    const table = rows.get(place.id);
    return table && (!table.layoutOnly || extra.includes(table.id)) && (place.x !== table.posX || place.y !== table.posY || place.rotation !== table.rotation);
  });
}

/** `base` with what the person asked to change, and the extra tables that are new or different with it. */
export function withTables(base: LayoutChanges, asked: TableChanges, tables: TableRow[]): WithTables {
  const created = newTables(asked, tables);
  if (!created.ok) return created;
  const { added } = created;
  const all: TableRow[] = [...tables.filter((table) => !added.some((row) => row.id === table.id)), ...added.map((table) => ({ ...table, layoutOnly: true }))];
  const named = namedTables(all, asked);
  if (named.unknown.length) return refuse("table_not_found", `No such table: ${quoted(named.unknown)}. Take the tables from listTables, and the extra ones from getLayouts.`);

  const rows = new Map(all.map((table) => [table.id, table]));
  const conflict = contradiction(named, added, rows);
  if (conflict) return conflict;

  const room: Room = { base, named, added, rows, all };
  const { extra, closed } = closedAndExtra(room);
  const usable = all.filter((table) => (table.layoutOnly ? extra.includes(table.id) : !closed.includes(table.id)));
  const shut = named.joins.flatMap((join) => join.tables).filter((id) => !usable.some((table) => table.id === id));
  if (shut.length) {
    return refuse("invalid_request", `Closed, so not to be joined: ${quoted(shut.map((id) => rows.get(id)?.name ?? id))}. Open them in the same change, or join other tables.`);
  }
  return { ok: true, extraTables: added, changes: inOrder({ closed, extra, joins: joinsOf(room, usable), moved: movedOf(room, extra) }) };
}
