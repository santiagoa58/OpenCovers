import { and, eq, isNull, or } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { idempotencyKeys, reservations, venues, waitlist } from "../db/schema";
import * as schema from "../db/schema";
import { claimKey } from "./idempotency";
import type { Origin } from "./origin";
import { walkIn } from "./reservation-create";
import { cancelReservation } from "./reservation-status";
import type { WriteErrorCode } from "./reservation-types";
import { localDateTime } from "./time";

export type Db = NodePgDatabase<typeof schema>;
type DbTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface WaitlistEntry {
  id: string;
  venueId: string;
  partySize: number;
  zone: string;
  guestName: string;
  guestContact: string;
  status: string;
  reservationId: string | null;
  createdAt: string;
  /** The local date a guest asked for through the public join, or null for the same-day queue (C76). */
  date: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  source: string;
}

export type AddResult =
  | { ok: true; id: string }
  | { ok: false; code: "venue_not_found" | "invalid_request" };

export type CancelResult =
  | { ok: true }
  | { ok: false; code: "waitlist_entry_not_found" | "invalid_transition" | "invalid_request" };

export type SeatResult =
  | { ok: true; reservationId: string }
  | { ok: false; code: "waitlist_entry_not_found" | "invalid_transition" | WriteErrorCode };

export type UnseatResult =
  | { ok: true; reservationId: string; version: number }
  | { ok: false; code: "waitlist_entry_not_found" | "invalid_transition" | "invalid_request" };

class WaitlistFailure extends Error {
  constructor(public code: "waitlist_entry_not_found" | "invalid_transition" | "invalid_request") {
    super(code);
  }
}

function toEntry(row: typeof waitlist.$inferSelect): WaitlistEntry {
  return {
    id: row.id,
    venueId: row.venueId,
    partySize: row.partySize,
    zone: row.zone,
    guestName: row.guestName,
    guestContact: row.guestContact,
    status: row.status,
    reservationId: row.reservationId,
    createdAt: row.createdAt.toISOString(),
    // Never the consent time or anything of the leave link (C76).
    date: row.date,
    windowStart: row.windowStart,
    windowEnd: row.windowEnd,
    source: row.source,
  };
}

/** Today's date in the venue's time zone, or null for an unknown venue. */
export async function venueToday(db: Db | DbTx, venueId: string): Promise<string | null> {
  const venue = (await db.select({ timezone: venues.timezone }).from(venues).where(eq(venues.id, venueId)).limit(1))[0];
  return venue ? localDateTime(new Date(), venue.timezone).date : null;
}

export async function addWaitlist(
  db: Db,
  venueId: string,
  input: { partySize: number; zone?: string; guestName?: string; guestContact?: string },
  key?: string,
): Promise<AddResult> {
  try {
    return await db.transaction(async (tx) => {
      if (key !== undefined) {
        const stored = await claimKey(tx, venueId, key);
        if (stored) {
          if (stored.kind !== "waitlist_add") throw new WaitlistFailure("invalid_request");
          return { ok: true as const, id: stored.reservationId };
        }
      }
      const id = crypto.randomUUID();
      await tx.insert(waitlist).values({
        id,
        venueId,
        partySize: input.partySize,
        zone: input.zone ?? "",
        guestName: input.guestName ?? "",
        guestContact: input.guestContact ?? "",
      });
      if (key !== undefined) {
        await tx.insert(idempotencyKeys).values({ key, venueId, reservationId: id, kind: "waitlist_add", version: 1 });
      }
      return { ok: true as const, id };
    });
  } catch (error) {
    if (error instanceof WaitlistFailure) return { ok: false, code: "invalid_request" };
    throw error;
  }
}

/**
 * The waiting entries, oldest first (C76). Without `date`, or with today's, the same-day queue (a null date) and
 * today's entries; with another date, only the entries of that date.
 */
export async function listWaitlist(db: Db, venueId: string, date?: string): Promise<WaitlistEntry[]> {
  const today = (await venueToday(db, venueId)) ?? localDateTime(new Date()).date;
  const day = date ?? today;
  const rows = await db
    .select()
    .from(waitlist)
    .where(
      and(
        eq(waitlist.venueId, venueId),
        eq(waitlist.status, "waiting"),
        day === today ? or(isNull(waitlist.date), eq(waitlist.date, day)) : eq(waitlist.date, day),
      ),
    )
    .orderBy(waitlist.createdAt, waitlist.id);
  return rows.map(toEntry);
}

type EntryRow = typeof waitlist.$inferSelect;
type StoredKey = NonNullable<Awaited<ReturnType<typeof claimKey>>>;

async function lockEntry(tx: DbTx, venueId: string, entryId: string): Promise<EntryRow | undefined> {
  const [row] = await tx
    .select()
    .from(waitlist)
    .where(and(eq(waitlist.venueId, venueId), eq(waitlist.id, entryId)))
    .for("update");
  return row;
}

function replaySeat(stored: StoredKey, row: EntryRow): SeatResult {
  if (stored.kind === "create" && row.reservationId === stored.reservationId) {
    return { ok: true, reservationId: stored.reservationId };
  }
  // Any other stored key (another entry's seat, an unrelated create or write) is a reused key.
  return { ok: false, code: "invalid_request" };
}

async function seatsToday(tx: DbTx, venueId: string, row: EntryRow): Promise<boolean> {
  if (row.status !== "waiting") return false;
  // A seat is a walk-in now, so only today's queue seats: an entry for another date stays waiting (C77, Q8).
  return row.date === null || row.date === (await venueToday(tx, venueId));
}

export async function seatWaitlist(
  db: Db,
  venueId: string,
  entryId: string,
  key: string,
  origin: Origin | null,
): Promise<SeatResult> {
  return db.transaction(async (tx): Promise<SeatResult> => {
    // Key lock first, then the entry row, the order cancelWaitlist takes them in.
    const stored = await claimKey(tx, venueId, key);
    const row = await lockEntry(tx, venueId, entryId);
    if (!row) return { ok: false, code: "waitlist_entry_not_found" };
    if (stored) return replaySeat(stored, row);
    if (!(await seatsToday(tx, venueId, row))) return { ok: false, code: "invalid_transition" };

    const result = await walkIn(
      tx,
      venueId,
      {
        partySize: row.partySize,
        zone: row.zone || undefined,
        guestName: row.guestName || undefined,
        guestContact: row.guestContact || undefined,
        origin,
      },
      key,
    );
    if (!result.ok) return result;

    // After the walk-in's event, so it must not wait: this transaction already holds the entry's row lock.
    await tx
      .update(waitlist)
      .set({ status: "seated", reservationId: result.id })
      .where(and(eq(waitlist.venueId, venueId), eq(waitlist.id, entryId)));
    return { ok: true, reservationId: result.id };
  });
}

function replayUnseat(stored: StoredKey, row: EntryRow): UnseatResult {
  // The entry leaves `seated` only through an unseat, so a cancel key of its walk-in on an entry that no longer
  // sits is this unseat. On an entry still `seated` it is a direct cancel of the booking: a reused key.
  if (stored.kind === "cancel" && row.reservationId === stored.reservationId && row.status !== "seated") {
    return { ok: true, reservationId: stored.reservationId, version: stored.version };
  }
  // Any other stored key (another entry's unseat, a seat, an unrelated write) is a reused key.
  throw new WaitlistFailure("invalid_request");
}

/** The walk-in a seated entry created, locked, while it is still seated. */
async function lockSeatedWalkIn(tx: DbTx, venueId: string, row: EntryRow) {
  if (row.status !== "seated" || !row.reservationId) throw new WaitlistFailure("invalid_transition");
  const reservationId = row.reservationId;
  const booking = (
    await tx
      .select({ status: reservations.status, version: reservations.version })
      .from(reservations)
      .where(and(eq(reservations.venueId, venueId), eq(reservations.id, reservationId)))
      .for("update")
  )[0];
  if (!booking || booking.status !== "seated") throw new WaitlistFailure("invalid_transition");
  return { reservationId, booking };
}

/**
 * Takes a seat back (C80): the walk-in the seat created is cancelled and the entry waits again, in one transaction,
 * with its place in the queue (its `createdAt`) and, for a public entry, its leave link. Only while that walk-in is
 * still `seated`: a visit that ended, or a booking that staff changed to another status, is no longer a seat to undo.
 * The cancel is the reservation's own write, so it carries the key, the next version, the tombstone and the event.
 * The entry keeps `reservationId`, which names the cancelled walk-in until the entry is seated again, so a repeat of
 * the key is recognised as this entry's unseat.
 */
export async function unseatWaitlist(
  db: Db,
  venueId: string,
  entryId: string,
  key: string,
  origin: Origin | null,
): Promise<UnseatResult> {
  try {
    return await db.transaction(async (tx): Promise<UnseatResult> => {
      // Key lock first, then the entry row, the order seatWaitlist and cancelWaitlist take them in.
      const stored = await claimKey(tx, venueId, key);
      const row = await lockEntry(tx, venueId, entryId);
      if (!row) throw new WaitlistFailure("waitlist_entry_not_found");
      if (stored) return replayUnseat(stored, row);
      const { reservationId, booking } = await lockSeatedWalkIn(tx, venueId, row);

      const cancelled = await cancelReservation(tx, venueId, reservationId, key, origin);
      if (!cancelled.ok) throw new WaitlistFailure("invalid_transition");

      // After the cancel's event, so it must not wait (ADR-0026): this transaction already holds the entry's row lock.
      await tx
        .update(waitlist)
        .set({ status: "waiting" })
        .where(and(eq(waitlist.venueId, venueId), eq(waitlist.id, entryId)));
      return { ok: true, reservationId, version: booking.version + 1 };
    });
  } catch (error) {
    if (error instanceof WaitlistFailure) return { ok: false, code: error.code };
    throw error;
  }
}

export async function cancelWaitlist(
  db: Db,
  venueId: string,
  entryId: string,
  key?: string,
): Promise<CancelResult> {
  try {
    return await db.transaction(async (tx) => {
      const stored = key === undefined ? undefined : await claimKey(tx, venueId, key);
      if (stored) {
        if (stored.kind !== "waitlist_cancel" || stored.reservationId !== entryId) {
          throw new WaitlistFailure("invalid_request");
        }
        return { ok: true as const };
      }
      const row = await lockEntry(tx, venueId, entryId);
      if (!row) throw new WaitlistFailure("waitlist_entry_not_found");
      if (row.status !== "waiting") throw new WaitlistFailure("invalid_transition");
      await markCancelled(tx, venueId, entryId);
      if (key !== undefined) {
        await tx
          .insert(idempotencyKeys)
          .values({ key, venueId, reservationId: entryId, kind: "waitlist_cancel", version: 1 });
      }
      return { ok: true as const };
    });
  } catch (error) {
    if (error instanceof WaitlistFailure) return { ok: false, code: error.code };
    throw error;
  }
}

/**
 * The staff cancel's write, shared with the guest leave (C75). The caller holds the entry's row lock and has seen it
 * `waiting`. A staff cancel leaves a public entry's leave link alone (Q8): the guest still reads the entry.
 */
export async function markCancelled(tx: DbTx, venueId: string, entryId: string): Promise<void> {
  await tx
    .update(waitlist)
    .set({ status: "cancelled" })
    .where(and(eq(waitlist.venueId, venueId), eq(waitlist.id, entryId)));
}
