import type { LayoutChanges } from "../layout-room";
import type { LayoutsView } from "../layouts";
import { layoutName, localTime } from "./layout-api";

type NameOf = (id: string) => string;

const inWords = ({ closed, extra, joins, moved }: LayoutChanges, name: NameOf) => ({
  closes: closed.map(name),
  joins: joins.map((join) => ({ tables: join.tables.map(name), seats: join.seats })),
  extraTables: extra.map(name),
  moves: moved.map(({ id, x, y, rotation }) => ({ table: name(id), x, y, rotation })),
});

function whyOn(on: LayoutsView["on"]): string {
  if (on.reason === "choice") return `chosen by ${on.by}`;
  return on.reason === "schedule" ? "its schedule" : "nothing else is on";
}

function untilWhen(on: LayoutsView["on"], timezone: string): string {
  if (on.until) return localTime(timezone, on.until);
  return on.reason === "choice" ? "someone changes it" : "no end";
}

function describeOn(view: LayoutsView, name: NameOf, timezone: string) {
  const { on } = view;
  return {
    layout: layoutName(view, on.layoutId),
    changedJustForThisTime: on.changed,
    why: whyOn(on),
    until: untilWhen(on, timezone),
    ...inWords(on.changes, name),
  };
}

function describePlanned(view: LayoutsView, name: NameOf, timezone: string) {
  const now = new Date().toISOString();
  return view.choices
    .filter((choice) => choice.startsAt > now)
    .map((choice) => ({
      id: choice.id,
      layout: layoutName(view, choice.layoutId),
      from: localTime(timezone, choice.startsAt),
      until: choice.endsAt ? localTime(timezone, choice.endsAt) : "someone changes it",
      by: choice.by,
      ...(choice.changes ? { changedJustForThisTime: true, ...inWords(choice.changes, name) } : {}),
    }));
}

/** The layouts in words the model can use: names for tables and layouts, and the restaurant's own time. */
export function describeLayouts(view: LayoutsView, tables: { id: string; name: string }[], timezone: string) {
  const names = new Map([...tables, ...view.extraTables].map((table) => [table.id, table.name]));
  const name: NameOf = (id) => names.get(id) ?? id;
  return {
    version: view.version,
    on: describeOn(view, name, timezone),
    layouts: view.layouts.map((layout) => ({ id: layout.id, name: layout.name, ...inWords(layout.changes, name) })),
    schedules: view.schedules.map(({ id, layoutId, from, until, days, start, end }) => ({ id, layout: layoutName(view, layoutId), from, until, weekdays: days, start, end })),
    planned: describePlanned(view, name, timezone),
    extraTables: view.extraTables.map(({ id, name: own, seats, zone }) => ({ id, name: own, seats, zone: zone || undefined })),
    needTable: view.needTable.map(({ date, parties }) => ({
      date,
      parties: parties.map((party) => ({ reservationId: party.id, time: party.time, guestName: party.guestName || undefined, partySize: party.partySize, tables: party.tables.map(name) })),
    })),
    canUndoChangeBy: view.undo?.by,
  };
}
