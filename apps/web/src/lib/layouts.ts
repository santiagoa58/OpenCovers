import type { FloorTable, LayoutChanges, LayoutChoice, Layouts, LayoutSchedule, Table } from "@/lib/api";
import { parseIso, shiftIso } from "@/lib/date";

export const NO_CHANGES: LayoutChanges = { closed: [], extra: [], joins: [], moved: [] };

/** The choices that are still to come: a layout, or changes to the tables, planned for a later time. */
export const plannedChoices = (view: Layouts): LayoutChoice[] => view.choices.filter((choice) => Date.parse(choice.startsAt) > Date.now());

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

/** The extra tables that a layout, or changes made for a time, still put out. The others leave with the last one that did, or once no party holds them. */
export function extrasInUse(view: Pick<Layouts, "layouts" | "choices">, extras: Table[]): Table[] {
  const used = new Set([...view.layouts.map((layout) => layout.changes), ...view.choices.map((choice) => choice.changes ?? NO_CHANGES)].flatMap((changes) => changes.extra));
  return extras.filter((table) => used.has(table.id));
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The parties that a change leaves without a table, apart from those who had none to sit at before it. */
export function newlyWithoutTable(before: Layouts, after: Layouts): Layouts["needTable"] {
  const already = new Set(before.needTable.flatMap((day) => day.parties.map((party) => party.id)));
  return after.needTable
    .map((day) => ({ ...day, parties: day.parties.filter((party) => !already.has(party.id)) }))
    .filter((day) => day.parties.length > 0);
}

/** The extra tables as they are now, with those that were changed or added since `before`. */
export function withOwnExtras(now: Table[], before: Table[], own: Table[]): Table[] {
  const mine = own.filter((table) => !before.some((other) => same(other, table)) || !now.some((other) => other.id === table.id));
  return [...now.filter((table) => !mine.some((other) => other.id === table.id)), ...mine];
}

/** The days of the week a schedule comes on. Dates that span less than a week have only some of them. */
function daysOf({ from, until, days }: LayoutSchedule): number[] {
  if (!from || !until || shiftIso(from, 6) <= until) return days;
  const within = [0, 1, 2, 3, 4, 5].map((ahead) => shiftIso(from, ahead)).filter((date) => date <= until);
  return within.map((date) => parseIso(date).getDay() || 7).filter((day) => from === until || days.includes(day));
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Whether two schedules can be on at the same moment, so that their order decides. */
export function schedulesMeet(a: LayoutSchedule, b: LayoutSchedule): boolean {
  if ((a.from && b.until && a.from > b.until) || (b.from && a.until && b.from > a.until)) return false;
  const DAY = 24 * 60;
  // Hours as stretches of a week that starts on Monday. Those past midnight reach into the next day.
  const stretches = (schedule: LayoutSchedule) =>
    daysOf(schedule).map((day) => {
      const { start, end } = schedule;
      const from = start ? minutes(start) : 0;
      const until = start && end ? minutes(end) + (end <= start ? DAY : 0) : DAY;
      return [(day - 1) * DAY + from, (day - 1) * DAY + until];
    });
  return stretches(a).some(([from, until]) =>
    stretches(b).some(([start, end]) => [-7 * DAY, 0, 7 * DAY].some((week) => from < end + week && start + week < until)),
  );
}
