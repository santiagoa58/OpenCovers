import type { LayoutChanges, Table } from "@/lib/api";

/**
 * The tables of the room a floor layout makes. A table it closes is not in the room.
 * An extra table it puts out is, like any other. A table it moves stands where it puts it. An extra table it does not
 * put out stays as it is, a table of the room only while a party sits at it. Joins are not applied: the plan has never
 * drawn joined tables as one.
 */
export function roomWith(tables: Table[], changes: LayoutChanges | undefined): Table[] {
  if (!changes) return tables;
  return tables.flatMap((table) => {
    if (changes.closed.includes(table.id)) return [];
    const moved = changes.moved.find((place) => place.id === table.id);
    const placed = moved ? { ...table, posX: moved.x, posY: moved.y, rotation: moved.rotation } : table;
    if (!placed.layoutOnly || !changes.extra.includes(table.id)) return [placed];
    const { layoutOnly: _extra, ...inRoom } = placed;
    return [inRoom];
  });
}

/**
 * The tables a party can be given: those of the room at its time, and the ones it already has, so a party at a table
 * that is closed or put away then still reads as being there.
 */
export function tablesToChoose(all: Table[], room: Table[], held: string[]): Table[] {
  const inRoom = new Set(room.filter((table) => !table.layoutOnly).map((table) => table.id));
  return all.filter((table) => inRoom.has(table.id) || held.includes(table.id));
}

/** The room from a minute of the day on, until the next one takes over. */
export interface RoomFrom {
  from: number;
  tables: Table[];
}

/** The room at a minute of the day: the last that took over by then. Before the first, the first. */
export function roomAt(rooms: RoomFrom[], minute: number): Table[] {
  return ([...rooms].reverse().find((room) => room.from <= minute) ?? rooms[0])?.tables ?? [];
}

/** Every table that is in the room at some time of the day, as a table of the room where any of the rooms puts it out. */
export function tablesOverDay(rooms: RoomFrom[]): Table[] {
  const all = rooms.flatMap((room) => room.tables);
  const ids = [...new Set(all.map((table) => table.id))];
  return ids.flatMap((id) => {
    const found = all.find((table) => table.id === id && !table.layoutOnly) ?? all.find((table) => table.id === id);
    return found ? [found] : [];
  });
}
