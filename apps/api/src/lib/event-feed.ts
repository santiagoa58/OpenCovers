import { and, eq, gt, lt } from "drizzle-orm";
import { events, venues } from "../db/schema";
import { venueOf } from "./reservation-channel";
import type { Db } from "./reservation-types";

export async function getEvents(db: Db, venueId: string, afterId: number, limit: number) {
  const rows = await db
    .select()
    .from(events)
    .where(and(eq(events.venueId, venueId), gt(events.id, afterId)))
    .orderBy(events.id)
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    reservationId: r.reservationId,
    version: r.version,
    tombstoneHash: r.tombstoneHash ?? undefined,
    occurredAt: r.occurredAt.toISOString(),
  }));
}

export async function getEventsWatermark(db: Db, venueId: string): Promise<number> {
  const venue = await venueOf(db, venueId);
  return venue?.eventsWatermark ?? 0;
}

export async function pruneEvents(db: Db, venueId: string, cutoff: Date): Promise<void> {
  const pruned = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.venueId, venueId), lt(events.occurredAt, cutoff)));
  if (pruned.length === 0) return;
  // TODO(events): `Math.max(...)` over every pruned id throws a RangeError once a venue has a large backlog (a few
  // hundred thousand), so retention never prunes it. Also, the select, delete and watermark update are not one
  // transaction: a crash between them leaves events gone with the watermark unmoved. Use one transaction and `max()` in SQL.
  const maxId = Math.max(...pruned.map((e) => e.id));
  await db
    .delete(events)
    .where(and(eq(events.venueId, venueId), lt(events.occurredAt, cutoff)));
  await db
    .update(venues)
    .set({ eventsWatermark: maxId })
    .where(eq(venues.id, venueId));
}
