import { and, eq, gt, inArray, lt, ne, notExists, sql } from "drizzle-orm";
import { reservations, tableAllocations } from "../db/schema";
import { NO_CHANGES, type LayoutRoom, type Unit } from "./layout-room";
import { loadLayoutRoom, unavailableDetails } from "./layouts";
import { ReservationError } from "./reservation-errors";
import { ACTIVE_STATUSES } from "./reservation-statuses";
import type { Db, DbTx, Reason, VenueRow } from "./reservation-types";
import { lockPlanner, tablesExist } from "./table-locks";
import { joinTables, pickTables } from "./table-pick";

export type TableFit = { ok: true; tableIds: string[] } | { ok: false; reason: Reason };

/** The seats of the room as it normally is. A layout that closes tables makes the room full sooner, not the restaurant smaller. */
export const largestParty = (layout: LayoutRoom, zone: string) =>
  layout.unitsWith(NO_CHANGES).filter((unit) => !zone || unit.zone === zone).reduce((sum, unit) => sum + unit.seats, 0);

/** The tables a party gets out of `allTables`, the tables and joins its zone allows, while `busyIds` are held. */
export function fitTables(
  allTables: Unit[],
  normally: number,
  busyIds: ReadonlySet<string>,
  partySize: number,
  zone: string,
  /** Join tables when no single one seats the party. False for staff, who are asked instead (ADR-0035). */
  join = true,
): TableFit {
  const zoneDetail = zone ? { zone } : {};
  const totalCapacity = Math.max(normally, allTables.reduce((sum, t) => sum + t.seats, 0));
  if (partySize > totalCapacity) {
    return {
      ok: false,
      reason: {
        code: "party_size_too_large",
        message: "The party is larger than the bookable capacity.",
        details: { partySize, largestParty: totalCapacity, ...zoneDetail },
      },
    };
  }
  const free = allTables.filter((t) => !t.members.some((id) => busyIds.has(id)));
  // One table when one seats the party. A booking online or by key with none that does gets tables of one area that
  // stand together: a guest cannot choose (ADR-0033). Staff are told which tables could be joined, and choose
  // (ADR-0035). A plan never joins.
  const single = pickTables(free, partySize);
  const joinable = single ? null : joinTables(free, partySize, allTables.flatMap((t) => t.boxes ?? []));
  const picked = single ?? (join ? joinable : null);
  if (picked !== null) return { ok: true, tableIds: free.filter((t) => picked.includes(t.id)).flatMap((t) => t.members) };
  const joined = joinable && { joinable: free.filter((t) => joinable.includes(t.id)).flatMap((t) => t.members).sort() };
  return {
    ok: false,
    reason: {
      code: "no_suitable_table",
      message: "No free table combination fits the party.",
      details: {
        partySize,
        tablesFree: free.length,
        tablesTotal: allTables.length,
        seatsFree: free.reduce((sum, t) => sum + t.seats, 0),
        largestFreeTable: free.reduce((max, t) => Math.max(max, t.seats), 0),
        ...zoneDetail,
        ...joined,
      },
    },
  };
}

export async function tableReasons(
  exec: Db | DbTx,
  venue: VenueRow,
  startsAt: Date,
  endsAt: Date,
  partySize: number,
  zone: string,
  exceptId?: string,
  join = true,
): Promise<TableFit> {
  const layout = await loadLayoutRoom(exec, venue.id, venue.timezone, startsAt);
  const busy = await exec
    .selectDistinct({ tableId: tableAllocations.tableId })
    .from(tableAllocations)
    .where(
      and(
        eq(tableAllocations.venueId, venue.id),
        eq(tableAllocations.active, true),
        lt(tableAllocations.startsAt, endsAt),
        gt(tableAllocations.endsAt, startsAt),
        exceptId ? ne(tableAllocations.reservationId, exceptId) : undefined,
      ),
    );
  const units = layout.unitsDuring(startsAt, endsAt).filter((unit) => !zone || unit.zone === zone);
  return fitTables(units, largestParty(layout, zone), new Set(busy.map((b) => b.tableId)), partySize, zone, join);
}

/**
 * The seats a party has at tables someone named, for its whole visit. Refuses tables that are gone, and those the
 * layout on at the time closes or offers only as part of a join (ADR-0032). The planner's lock keeps the layouts and
 * the tables as they are until the transaction ends.
 */
export async function namedSeats(tx: DbTx, venue: VenueRow, tableIds: string[], startsAt: Date, endsAt: Date): Promise<number> {
  await lockPlanner(tx, venue.id);
  if (!(await tablesExist(tx, venue.id, tableIds))) throw new ReservationError("invalid_request");
  const layout = await loadLayoutRoom(tx, venue.id, venue.timezone, startsAt);
  const seats = layout.seatsDuring(tableIds, startsAt, endsAt);
  if (seats === null) {
    throw new ReservationError("table_unavailable", unavailableDetails(layout, layout.whyUnavailable(tableIds, startsAt, endsAt)));
  }
  return seats;
}

export function unseatedBetween(exec: Db | DbTx, venueId: string, startsAt: Date, endsAt: Date, exceptId?: string) {
  return exec
    .select({ partySize: reservations.partySize, startsAt: reservations.startsAt, endsAt: reservations.endsAt })
    .from(reservations)
    .where(
      and(
        eq(reservations.venueId, venueId),
        inArray(reservations.status, ACTIVE_STATUSES),
        lt(reservations.startsAt, endsAt),
        gt(reservations.endsAt, startsAt),
        notExists(
          exec
            .select({ one: tableAllocations.reservationId })
            .from(tableAllocations)
            .where(eq(tableAllocations.reservationId, reservations.id)),
        ),
        exceptId ? ne(reservations.id, exceptId) : undefined,
      ),
    );
}

export async function hasOverbookRoom(
  exec: Db | DbTx,
  venue: VenueRow,
  startsAt: Date,
  endsAt: Date,
  covers: number,
  opts: { lock?: boolean; exceptId?: string } = {},
): Promise<boolean> {
  if (covers > venue.overbookingCeiling) return false;
  if (opts.lock) {
    await exec.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`overbooking:${venue.id}`}, 0))`);
  }
  const unseated = await unseatedBetween(exec, venue.id, startsAt, endsAt, opts.exceptId);
  const used = unseated.reduce((sum, r) => sum + r.partySize, 0);
  return used + covers <= venue.overbookingCeiling;
}

/** The tables a reservation holds, in the order the database returns them. */
export async function heldTableIds(tx: DbTx, reservationId: string): Promise<string[]> {
  const held = await tx
    .select({ tableId: tableAllocations.tableId })
    .from(tableAllocations)
    .where(eq(tableAllocations.reservationId, reservationId));
  return held.map((t) => t.tableId);
}
