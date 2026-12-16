import { and, eq, gt, lt } from "drizzle-orm";
import { reservations, tableAllocations, tables } from "../db/schema";
import type { LayoutChanges, Unit } from "./layout-room";
import { loadLayoutRoom } from "./layouts";
import { venueOf } from "./reservation-channel";
import type { Db } from "./reservation-types";
import { addDays, formatTime, localDateTime, toTimestamp } from "./time";

/** What a table is doing at the instant the floor plan shows. */
export type FloorTableState = "free" | "reserved" | "seated";

export interface FloorTableParty {
  reservationId: string;
  partySize: number;
  guestName: string;
  /** Venue-local start of the party's table time, HH:MM. */
  time: string;
}

export interface FloorTable {
  id: string;
  name: string;
  seats: number;
  zone: string;
  shape: string;
  posX: number;
  posY: number;
  rotation: number;
  /** A party holds the table at this instant, whether it has arrived (`seated`) or not yet (`reserved`). */
  occupied: boolean;
  state: FloorTableState;
  reservationId?: string;
  partySize?: number;
  guestName?: string;
  /** Venue-local start and end of the shown party's table time, HH:MM. */
  time?: string;
  until?: string;
  /** Live view only: the seated party has stayed past the end of its table time. */
  overdue?: boolean;
  /** The next party that holds this table later the same day, or that is waiting for it now. */
  next?: FloorTableParty;
  /** The layout on at this instant does not offer the table (ADR-0032). */
  closed?: true;
  /** It is one table with others now, with these seats. */
  joined?: { tables: string[]; seats: number };
  /** An extra table, which only a layout puts out. */
  layoutOnly?: true;
}

/** A party seated early or staying late is still at its table. Past this, a forgotten "seated" stops showing. */
const SEATED_OUTSIDE_WINDOW_MS = 6 * 60 * 60 * 1000;

type TableRow = typeof tables.$inferSelect;
type Place = LayoutChanges["moved"][number];

/** The parties holding tables from `from` to `until`, earliest first. */
function heldBetween(db: Db, venueId: string, from: Date, until: Date) {
  return db
    .select({
      tableId: tableAllocations.tableId,
      startsAt: tableAllocations.startsAt,
      endsAt: tableAllocations.endsAt,
      reservationId: tableAllocations.reservationId,
      status: reservations.status,
      partySize: reservations.partySize,
      guestName: reservations.guestName,
    })
    .from(tableAllocations)
    .innerJoin(reservations, eq(tableAllocations.reservationId, reservations.id))
    .where(
      and(
        eq(tableAllocations.venueId, venueId),
        eq(tableAllocations.active, true),
        gt(tableAllocations.endsAt, from),
        lt(tableAllocations.startsAt, until),
      ),
    )
    .orderBy(tableAllocations.startsAt);
}

type Held = Awaited<ReturnType<typeof heldBetween>>[number];

function byTable(held: Held[]): Map<string, Held[]> {
  const grouped = new Map<string, Held[]>();
  for (const row of held) {
    const list = grouped.get(row.tableId);
    if (list) list.push(row);
    else grouped.set(row.tableId, [row]);
  }
  return grouped;
}

/** The instant the plan shows, and what it needs to know about it. */
interface Moment {
  point: Date;
  live: boolean;
  timezone: string;
}

/** The party a table shows: a seated one first, then one that lingers in the live room, then the booked one. */
function shownParty(rows: Held[], { point, live }: Moment): Held | undefined {
  const current = rows.find((row) => row.startsAt <= point && row.endsAt > point);
  // The latest seated party outside its own table time: it stayed late, or sat down early.
  const lingering = live
    ? rows.filter((row) => row.status === "seated" && row !== current).at(-1)
    : undefined;
  return current?.status === "seated" ? current : (lingering ?? current);
}

const partyOf = (row: Held, timezone: string): FloorTableParty => ({
  reservationId: row.reservationId,
  partySize: row.partySize,
  guestName: row.guestName,
  time: formatTime(row.startsAt, timezone),
});

function tablePlace(t: TableRow, unit: Unit | undefined, place: Place | undefined) {
  return {
    id: t.id,
    name: t.name,
    seats: t.seats,
    zone: t.zone,
    shape: t.shape,
    posX: place?.x ?? t.posX,
    posY: place?.y ?? t.posY,
    rotation: place?.rotation ?? t.rotation,
    ...(unit ? {} : { closed: true as const }),
    ...(unit && unit.members.length > 1 ? { joined: { tables: unit.members, seats: unit.seats } } : {}),
    ...(t.layoutOnly ? { layoutOnly: true as const } : {}),
  };
}

function floorTable(t: TableRow, rows: Held[], unit: Unit | undefined, place: Place | undefined, moment: Moment): FloorTable {
  const { point, timezone } = moment;
  const base = tablePlace(t, unit, place);
  const shown = shownParty(rows, moment);
  const upcoming = rows.find((row) => row !== shown && row.endsAt > point);
  const next = upcoming ? partyOf(upcoming, timezone) : undefined;
  if (!shown) return { ...base, occupied: false, state: "free" as const, next };
  const seated = shown.status === "seated";
  return {
    ...base,
    occupied: true,
    state: seated ? ("seated" as const) : ("reserved" as const),
    reservationId: shown.reservationId,
    partySize: shown.partySize,
    guestName: shown.guestName,
    time: formatTime(shown.startsAt, timezone),
    until: formatTime(shown.endsAt, timezone),
    overdue: seated && shown.endsAt <= point ? true : undefined,
    next,
  };
}

/**
 * The room at one instant. With no date and time it is the live room: the venue's clock, and a seated party stays on
 * its table until staff end the visit, even before or after its booked table time. With a date and time it is a
 * planning snapshot of the bookings alone.
 */
export async function getFloorPlan(
  db: Db,
  venueId: string,
  date?: string,
  time?: string,
  opts: { live?: boolean; now?: Date } = {},
): Promise<FloorTable[]> {
  const venue = await venueOf(db, venueId);
  if (!venue) return [];
  const live = opts.live ?? (date === undefined && time === undefined);
  const now = localDateTime(opts.now ?? new Date(), venue.timezone);
  const pointDate = date ?? now.date;
  const point = toTimestamp(pointDate, time ?? now.time, venue.timezone);
  const dayEnd = toTimestamp(addDays(pointDate, 1), "00:00", venue.timezone);
  const from = new Date(point.getTime() - SEATED_OUTSIDE_WINDOW_MS);
  const [allTables, layout, held] = await Promise.all([
    db.select().from(tables).where(eq(tables.venueId, venueId)).orderBy(tables.name),
    loadLayoutRoom(db, venueId, venue.timezone, point),
    heldBetween(db, venueId, from, dayEnd),
  ]);
  const rowsByTable = byTable(held);
  const { changes } = layout.at(point);
  const units = new Map(layout.unitsWith(changes).flatMap((unit) => unit.members.map((id) => [id, unit] as const)));
  const places = new Map(changes.moved.map((place) => [place.id, place]));
  const moment: Moment = { point, live, timezone: venue.timezone };
  return allTables
    .filter((t) => !t.layoutOnly || units.has(t.id) || rowsByTable.has(t.id))
    .map((t) => floorTable(t, rowsByTable.get(t.id) ?? [], units.get(t.id), places.get(t.id), moment));
}
