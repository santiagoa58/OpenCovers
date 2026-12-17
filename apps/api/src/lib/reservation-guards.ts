import { and, eq } from "drizzle-orm";
import { type idempotencyKeys, reservations } from "../db/schema";
import { ReservationError } from "./reservation-errors";
import type { DbTx, ReservationRow, SelfServiceWrite } from "./reservation-types";
import { linkWorks } from "./self-service";

type StoredKey = typeof idempotencyKeys.$inferSelect;

/** A replayed key has to be the same kind of write on the same reservation. */
export function assertReplay(existing: StoredKey, kind: string, id: string): void {
  if (existing.kind !== kind || existing.reservationId !== id) {
    throw new ReservationError("invalid_request");
  }
}

/** The reservation, locked for the rest of the transaction. */
export async function lockReservation(tx: DbTx, venueId: string, id: string): Promise<ReservationRow> {
  const current = (
    await tx
      .select()
      .from(reservations)
      .where(and(eq(reservations.id, id), eq(reservations.venueId, venueId)))
      .for("update")
      .limit(1)
  )[0];
  if (!current) throw new ReservationError("reservation_not_found");
  return current;
}

export async function lockForGuest(tx: DbTx, venueId: string, id: string, linkId: string, cancelKey?: string) {
  await tx
    .select({ id: reservations.id })
    .from(reservations)
    .where(and(eq(reservations.id, id), eq(reservations.venueId, venueId)))
    .for("update");
  if (!(await linkWorks(tx, linkId, cancelKey))) throw new ReservationError("self_service_link_invalid");
}

export function assertChangeable(current: ReservationRow, guest: SelfServiceWrite) {
  const changeableUntil = current.startsAt.getTime() - guest.cutoffMinutes * 60_000;
  if (current.status !== "booked" || Date.now() >= changeableUntil) throw new ReservationError("self_service_closed");
}
