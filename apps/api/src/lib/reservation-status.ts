import { and, eq } from "drizzle-orm";
import { idempotencyKeys, reservations, tableAllocations, tombstones } from "../db/schema";
import { appendEvents } from "./events";
import { claimKey } from "./idempotency";
import type { Origin } from "./origin";
import { venueOf } from "./reservation-channel";
import { ReservationError, writeFailure } from "./reservation-errors";
import { assertChangeable, assertReplay, lockForGuest, lockReservation } from "./reservation-guards";
import { ACTIVE_STATUSES, ALLOWED_TRANSITIONS } from "./reservation-statuses";
import type { CancelResult, Db, DbTx, ReservationRow, SelfServiceWrite, StatusTransition, WriteResult } from "./reservation-types";
import { revokeForCancel } from "./self-service";
import { sha256Hex } from "./sha256";
import { tablesExist } from "./table-locks";
import { nowInTimezone } from "./time";

interface CancelRequest {
  venueId: string;
  id: string;
  key: string;
  origin: Origin | null;
  hash: string;
  guest?: SelfServiceWrite;
}

async function applyCancel(tx: DbTx, { venueId, id, key, origin, hash, guest }: CancelRequest): Promise<void> {
  const existing = await claimKey(tx, venueId, key);
  if (guest) await lockForGuest(tx, venueId, id, guest.linkId, key);
  if (existing) {
    assertReplay(existing, "cancel", id);
    return;
  }
  const current = await lockReservation(tx, venueId, id);
  if (guest) assertChangeable(current, guest);
  if (current.status === "cancelled") throw new ReservationError("already_cancelled");
  const nextVersion = current.version + 1;
  await tx.update(reservations).set({ status: "cancelled", version: nextVersion }).where(eq(reservations.id, id));
  await tx.delete(tableAllocations).where(eq(tableAllocations.reservationId, id));
  // Erasure already wrote this reservation's tombstone, with the same hash.
  await tx.insert(tombstones).values({ reservationId: id, venueId, hash }).onConflictDoNothing();
  await tx.insert(idempotencyKeys).values({ key, venueId, reservationId: id, kind: "cancel", version: nextVersion });
  if (guest && !(await revokeForCancel(tx, guest.linkId, key))) {
    throw new ReservationError("self_service_link_invalid");
  }
  await appendEvents(tx, venueId, [{ type: "cancelled", reservationId: id, version: nextVersion, origin }]);
}

/** A guest cancel (`guest`) also revokes the link in the same transaction and mints none (ADR-0017, Q3). */
export async function cancelReservation(
  db: Db,
  venueId: string,
  id: string,
  key: string,
  origin: Origin | null,
  guest?: SelfServiceWrite,
): Promise<CancelResult> {
  const hash = await sha256Hex(id);
  try {
    await db.transaction((tx) => applyCancel(tx, { venueId, id, key, origin, hash, guest }));
    return { ok: true, hash };
  } catch (error) {
    if (error instanceof ReservationError) {
      return { ok: false, code: error.code as Extract<CancelResult, { ok: false }>["code"] };
    }
    throw error;
  }
}

/** The reservation holds tables that are still there. A table that was removed is not a table to sit at (ADR-0030). */
async function assertTablesHeld(tx: DbTx, venueId: string, held: { tableId: string }[]) {
  if (held.length === 0 || !(await tablesExist(tx, venueId, held.map((h) => h.tableId)))) {
    throw new ReservationError("table_required");
  }
}

async function assertSeatable(tx: DbTx, venueId: string, id: string) {
  const held = await tx
    .select({ tableId: tableAllocations.tableId })
    .from(tableAllocations)
    .where(and(eq(tableAllocations.reservationId, id), eq(tableAllocations.active, true)));
  await assertTablesHeld(tx, venueId, held);
}

// Reopening a no-show or completed seating must reclaim its table atomically.
// PostgreSQL's exclusion constraint rejects the restoration if another party now holds it.
async function reclaimTables(tx: DbTx, venueId: string, id: string) {
  const held = await tx.select({ tableId: tableAllocations.tableId })
    .from(tableAllocations).where(eq(tableAllocations.reservationId, id));
  await assertTablesHeld(tx, venueId, held);
  await tx.update(tableAllocations).set({ active: true }).where(eq(tableAllocations.reservationId, id));
}

/**
 * A booking is seated from its own day on, in the venue's time zone, so a party that comes early that day
 * still sits. It is a no-show only once its time has come. Moves back (a correction) are not limited.
 */
async function assertDue(tx: DbTx, venueId: string, current: ReservationRow, status: StatusTransition) {
  if (current.status !== "booked") return;
  if (status === "no_show") {
    if (Date.now() < current.startsAt.getTime()) throw new ReservationError("too_early");
    return;
  }
  if (status !== "seated") return;
  const venue = await venueOf(tx, venueId);
  if (nowInTimezone(venue.timezone).date < current.date) throw new ReservationError("too_early");
}

interface StatusRequest {
  venueId: string;
  id: string;
  status: StatusTransition;
  key: string;
  origin: Origin | null;
}

async function applyStatus(tx: DbTx, { venueId, id, status, key, origin }: StatusRequest): Promise<number> {
  const existing = await claimKey(tx, venueId, key);
  if (existing) {
    assertReplay(existing, "status", id);
    return existing.version;
  }
  const current = await lockReservation(tx, venueId, id);
  const allowed = ALLOWED_TRANSITIONS[status];
  if (!allowed?.includes(current.status)) {
    throw new ReservationError("invalid_transition");
  }
  if (status === "seated" && current.status === "booked") await assertSeatable(tx, venueId, id);
  await assertDue(tx, venueId, current, status);
  const nextVersion = current.version + 1;
  if (ACTIVE_STATUSES.includes(status) && !ACTIVE_STATUSES.includes(current.status)) await reclaimTables(tx, venueId, id);
  await tx.update(reservations).set({ status, version: nextVersion }).where(eq(reservations.id, id));
  if (!ACTIVE_STATUSES.includes(status)) {
    await tx.update(tableAllocations).set({ active: false }).where(eq(tableAllocations.reservationId, id));
  }
  await tx.insert(idempotencyKeys).values({ key, venueId, reservationId: id, kind: "status", version: nextVersion });
  await appendEvents(tx, venueId, [{ type: status, reservationId: id, version: nextVersion, origin }]);
  return nextVersion;
}

export async function setStatus(
  db: Db,
  venueId: string,
  id: string,
  status: StatusTransition,
  key: string,
  origin: Origin | null,
): Promise<WriteResult> {
  try {
    const version = await db.transaction((tx) => applyStatus(tx, { venueId, id, status, key, origin }));
    return { ok: true, id, version };
  } catch (error) {
    return writeFailure(error);
  }
}
