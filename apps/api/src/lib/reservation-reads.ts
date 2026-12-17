import { and, eq, gte, inArray, lt } from "drizzle-orm";
import { reservations, tableAllocations } from "../db/schema";
import { venueOf } from "./reservation-channel";
import type { Db, Reservation, ReservationRow } from "./reservation-types";
import { formatTime } from "./time";

const isoOrNull = (moment: Date | null) => (moment ? moment.toISOString() : null);

function toReservation(row: ReservationRow, timezone: string, tableIds: string[]): Reservation {
  return {
    id: row.id,
    date: row.date,
    time: formatTime(row.startsAt, timezone),
    service: row.service,
    zone: row.zone,
    partySize: row.partySize,
    status: row.status,
    durationMinutes: Math.round((row.endsAt.getTime() - row.startsAt.getTime()) / 60_000),
    version: row.version,
    bookedVia: row.bookedVia,
    basis: row.basis,
    ownerPrincipal: row.ownerPrincipal,
    guestName: row.guestName,
    guestContact: row.guestContact,
    guestId: row.guestId,
    consent: row.consent,
    consentRecordedAt: isoOrNull(row.consentRecordedAt),
    rating: row.rating,
    ratingRecordedAt: isoOrNull(row.ratingRecordedAt),
    commentary: row.commentary,
    reconfirmation: row.reconfirmation,
    reconfirmationRecordedAt: isoOrNull(row.reconfirmationRecordedAt),
    guestLocale: row.guestLocale,
    joined: row.joined,
    createdAt: row.createdAt.toISOString(),
    tableIds,
  };
}

async function withTables(db: Db, rows: ReservationRow[], timezone: string): Promise<Reservation[]> {
  if (rows.length === 0) return [];
  const allocations = await db
    .select({ reservationId: tableAllocations.reservationId, tableId: tableAllocations.tableId })
    .from(tableAllocations)
    .where(inArray(tableAllocations.reservationId, rows.map((r) => r.id)));
  const byReservation = new Map<string, string[]>();
  for (const a of allocations) {
    const held = byReservation.get(a.reservationId) ?? [];
    held.push(a.tableId);
    byReservation.set(a.reservationId, held);
  }
  return rows.map((r) => toReservation(r, timezone, (byReservation.get(r.id) ?? []).sort()));
}

export async function getReservation(db: Db, venueId: string, id: string): Promise<Reservation | null> {
  const venue = await venueOf(db, venueId);
  if (!venue) return null;
  const row = (
    await db.select().from(reservations).where(and(eq(reservations.id, id), eq(reservations.venueId, venueId))).limit(1)
  )[0];
  if (!row) return null;
  return (await withTables(db, [row], venue.timezone))[0];
}

export async function listByDate(db: Db, venueId: string, date: string): Promise<Reservation[]> {
  const venue = await venueOf(db, venueId);
  if (!venue) return [];
  const rows = await db
    .select()
    .from(reservations)
    .where(and(eq(reservations.venueId, venueId), eq(reservations.date, date)))
    .orderBy(reservations.startsAt);
  return withTables(db, rows, venue.timezone);
}

export async function listByPrincipal(
  db: Db,
  venueId: string,
  principal: string,
): Promise<Reservation[]> {
  const venue = await venueOf(db, venueId);
  if (!venue) return [];
  const rows = await db
    .select()
    .from(reservations)
    .where(
      and(eq(reservations.venueId, venueId), eq(reservations.ownerPrincipal, principal)),
    )
    .orderBy(reservations.startsAt);
  return withTables(db, rows, venue.timezone);
}

export async function searchReservations(
  db: Db,
  venueId: string,
  dateStart: string,
  dateEnd: string,
  statuses?: string[],
): Promise<Reservation[]> {
  const venue = await venueOf(db, venueId);
  if (!venue) return [];
  const conditions = [
    eq(reservations.venueId, venueId),
    gte(reservations.date, dateStart),
    lt(reservations.date, dateEnd),
  ];
  if (statuses && statuses.length > 0) {
    conditions.push(inArray(reservations.status, statuses));
  }
  const rows = await db.select().from(reservations).where(and(...conditions)).orderBy(reservations.startsAt);
  return withTables(db, rows, venue.timezone);
}
