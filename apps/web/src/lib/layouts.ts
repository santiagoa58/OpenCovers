import type { FloorTable, LayoutChanges, Layouts, LayoutSchedule, Table } from "@/lib/api";

export const NO_CHANGES: LayoutChanges = { closed: [], extra: [], joins: [], moved: [] };

/** The tables a party takes when it is given this one: itself, or every table it is joined with. */
export const tablesWith = (table: Pick<FloorTable, "id" | "joined">): string[] => table.joined?.tables ?? [table.id];

/** The seats a party gets with this table: those of the join it is part of, or its own. */
export const seatsWith = (table: Pick<FloorTable, "seats" | "joined">): number => table.joined?.seats ?? table.seats;

/** The tables as a layout leaves them: the normal ones where it puts them, and the extra ones it puts out. */
export function tablesIn(changes: LayoutChanges, tables: Table[], extras: Table[]) {
  const places = new Map(changes.moved.map((place) => [place.id, place]));
  return [...tables.filter((table) => !table.layoutOnly), ...extras.filter((table) => changes.extra.includes(table.id))].map((table) => {
    const place = places.get(table.id);
    const joined = changes.joins.find((join) => join.tables.includes(table.id));
    return {
      ...table,
      ...(place ? { posX: place.x, posY: place.y, rotation: place.rotation } : {}),
      ...(changes.closed.includes(table.id) ? { closed: true as const } : {}),
      ...(joined ? { joined } : {}),
    };
  });
}

/** The extra tables that a layout, or changes made for a time, still put out. The others leave with the last one that did. */
export function extrasInUse(view: Pick<Layouts, "layouts" | "choices">, extras: Table[]): Table[] {
  const used = new Set([...view.layouts.map((layout) => layout.changes), ...view.choices.map((choice) => choice.changes ?? NO_CHANGES)].flatMap((changes) => changes.extra));
  return extras.filter((table) => used.has(table.id));
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Whether two schedules can be on at the same moment, so that their order decides. */
export function schedulesMeet(a: LayoutSchedule, b: LayoutSchedule): boolean {
  if ((a.from && b.until && a.from > b.until) || (b.from && a.until && b.from > a.until)) return false;
  const DAY = 24 * 60;
  // Hours as stretches of a week that starts on Monday. Those past midnight reach into the next day.
  const stretches = ({ days, start, end }: LayoutSchedule) =>
    days.map((day) => {
      const from = start ? minutes(start) : 0;
      const until = start && end ? minutes(end) + (end <= start ? DAY : 0) : DAY;
      return [(day - 1) * DAY + from, (day - 1) * DAY + until];
    });
  return stretches(a).some(([from, until]) =>
    stretches(b).some(([start, end]) => [-7 * DAY, 0, 7 * DAY].some((week) => from < end + week && start + week < until)),
  );
}
