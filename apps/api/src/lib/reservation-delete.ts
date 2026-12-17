import { and, eq } from "drizzle-orm";
import { idempotencyKeys, reservations, sentEmails, tableAllocations, tombstones } from "../db/schema";
import { appendEvents } from "./events";
import { claimKey } from "./idempotency";
import type { Origin } from "./origin";
import { ReservationError, writeFailure } from "./reservation-errors";
import { assertReplay, lockReservation } from "./reservation-guards";
import type { Db, DbTx, WriteResult } from "./reservation-types";
import { sha256Hex } from "./sha256";

/** The statuses a reservation can be deleted from: it is over and holds no table (ADR-0037). */
export const DELETABLE_STATUSES = ["cancelled", "no_show"];

interface DeleteRequest {
  venueId: string;
  id: string;
  key: string;
  origin: Origin | null;
}

/**
 * Removes the reservation's row and what hangs off it, keeps a tombstone, and tells the feed with a `deleted` event.
 * The self-service links go with the row (their foreign key cascades). The idempotency keys stay: they hold no guest
 * data, and a replay of the key that created the reservation then answers not found instead of booking it again.
 */
async function applyDelete(tx: DbTx, { venueId, id, key, origin }: DeleteRequest): Promise<number> {
  const existing = await claimKey(tx, venueId, key);
  if (existing) {
    assertReplay(existing, "delete", id);
    return existing.version;
  }
  const current = await lockReservation(tx, venueId, id);
  if (!DELETABLE_STATUSES.includes(current.status)) throw new ReservationError("invalid_transition");
  const nextVersion = current.version + 1;
  const hash = await sha256Hex(id);
  await tx.delete(tableAllocations).where(eq(tableAllocations.reservationId, id));
  await tx.delete(sentEmails).where(and(eq(sentEmails.venueId, venueId), eq(sentEmails.reservationId, id)));
  await tx.delete(reservations).where(and(eq(reservations.venueId, venueId), eq(reservations.id, id)));
  // A cancel or an erasure already wrote this reservation's tombstone, with the same hash.
  await tx.insert(tombstones).values({ reservationId: id, venueId, hash }).onConflictDoNothing();
  await tx.insert(idempotencyKeys).values({ key, venueId, reservationId: id, kind: "delete", version: nextVersion });
  await appendEvents(tx, venueId, [{ type: "deleted", reservationId: id, version: nextVersion, tombstoneHash: hash, origin }]);
  return nextVersion;
}

/** Deletes a cancelled or no-show reservation for good (C91). */
export async function deleteReservation(db: Db, venueId: string, id: string, key: string, origin: Origin | null): Promise<WriteResult> {
  try {
    const version = await db.transaction((tx) => applyDelete(tx, { venueId, id, key, origin }));
    return { ok: true, id, version };
  } catch (error) {
    return writeFailure(error);
  }
}
