import type { LayoutChanges, Table } from "@/lib/api";

/**
 * The tables of the room on a day: the room the floor layout on that day makes. A table it closes is not in the room.
 * An extra table it puts out is, like any other. A table it moves stands where it puts it. An extra table it does not
 * put out stays as it is, a table of the room only while a party sits at it. Joins are not applied: the plan has never
 * drawn joined tables as one.
 */
export function roomOfDay(tables: Table[], changes: LayoutChanges | undefined): Table[] {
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
