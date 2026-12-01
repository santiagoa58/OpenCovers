import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { idempotencyKeys, reservations, tableAllocations, tables } from "../db/schema";
import type { ErrorCode } from "./errors";
import { appendEvents } from "./events";
import { claimKey } from "./idempotency";
import type { Origin } from "./origin";
import type { Db } from "./reservations";

export const seatingPlanSchema = z.strictObject({
  changes: z.array(z.strictObject({
    id: z.string().min(1),
    expectedVersion: z.number().int().positive(),
    partySize: z.number().int().positive().max(2147483647),
    tables: z.array(z.string().min(1)).min(1),
  })).min(1),
});
type Change = z.infer<typeof seatingPlanSchema>["changes"][number];
type Applied = { id: string; version: number };
type Result = { ok: true; changed: Applied[] } | { ok: false; code: ErrorCode };

class PlanError extends Error {
  constructor(readonly code: ErrorCode) { super(code); }
}

function pgCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const e = error as { code?: string; cause?: unknown };
  return e.code ?? pgCode(e.cause);
}

/** Apply only the final assigned tables and party sizes, never intermediate draft states.
 * Reservations retain their stored arrival, end, service, guest, status, and other metadata.
 * Lock changed reservations in a stable order; the database exclusion constraint also checks
 * every unchanged booking, including bookings outside the draft date and concurrent writes.
 */
export async function applySeatingPlan(
  db: Db, venueId: string, changes: Change[], key: string, origin: Origin | null,
): Promise<Result> {
  if (new Set(changes.map(c => c.id)).size !== changes.length ||
      changes.some(c => new Set(c.tables).size !== c.tables.length)) {
    return { ok: false, code: "invalid_request" };
  }
  const ordered = changes.map(c => ({ ...c, tables: [...c.tables].sort() }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const digest = createHash("sha256").update(JSON.stringify(ordered)).digest("hex");
  const kind = "seating-plan:" + digest;
  try {
    const changed = await db.transaction(async tx => {
      const prior = await claimKey(tx, venueId, key);
      if (prior) {
        if (prior.kind !== kind) throw new PlanError("invalid_request");
        return [];
      }
      const ids = ordered.map(c => c.id);
      const current = await tx.select().from(reservations)
        .where(and(eq(reservations.venueId, venueId), inArray(reservations.id, ids)))
        .orderBy(reservations.id).for("update");
      if (current.length !== ids.length) throw new PlanError("reservation_not_found");
      const byId = new Map(current.map(r => [r.id, r]));
      const tableIds = [...new Set(ordered.flatMap(c => c.tables))].sort();
      const catalog = await tx.select().from(tables)
        .where(and(eq(tables.venueId, venueId), inArray(tables.id, tableIds)))
        .orderBy(tables.id).for("share");
      if (catalog.length !== tableIds.length) throw new PlanError("invalid_request");
      const capacity = new Map(catalog.map(t => [t.id, t.seats]));
      const previous = await tx.select().from(tableAllocations)
        .where(and(eq(tableAllocations.venueId, venueId), inArray(tableAllocations.reservationId, ids)));
      const modifications = ordered.filter(c => {
        const row = byId.get(c.id)!;
        if (row.version !== c.expectedVersion) throw new PlanError("reservation_changed");
        if (row.status !== "booked" && row.status !== "seated") throw new PlanError("invalid_transition");
        if (c.tables.reduce((sum, id) => sum + (capacity.get(id) ?? 0), 0) < c.partySize) {
          throw new PlanError("party_size_too_large");
        }
        const existing = previous.filter(a => a.reservationId === c.id).map(a => a.tableId).sort();
        return row.partySize !== c.partySize || existing.join("\0") !== c.tables.join("\0");
      });
      // Clear ALL moving allocations before inserting any final assignment. A swap is
      // valid as a whole even though either individual move would violate the constraint.
      if (modifications.length) {
        await tx.delete(tableAllocations).where(and(
          eq(tableAllocations.venueId, venueId),
          inArray(tableAllocations.reservationId, modifications.map(c => c.id)),
        ));
      }
      const applied: Applied[] = [];
      for (const change of modifications) {
        const row = byId.get(change.id)!;
        const version = row.version + 1;
        await tx.update(reservations).set({ partySize: change.partySize, version })
          .where(and(eq(reservations.venueId, venueId), eq(reservations.id, change.id)));
        await tx.insert(tableAllocations).values(change.tables.map(tableId => ({
          reservationId: row.id, venueId, tableId, startsAt: row.startsAt, endsAt: row.endsAt,
        })));
        applied.push({ id: row.id, version });
      }
      const first = current[0];
      await tx.insert(idempotencyKeys).values({
        key, venueId, reservationId: first.id, kind,
        version: applied.find(a => a.id === first.id)?.version ?? first.version,
      });
      await appendEvents(tx, venueId, applied.map(a => ({
        type: "modified", reservationId: a.id, version: a.version, origin,
      })));
      return applied;
    });
    return { ok: true, changed };
  } catch (error) {
    if (error instanceof PlanError) return { ok: false, code: error.code };
    const code = pgCode(error);
    if (code === "23P01") return { ok: false, code: "slot_taken" };
    if (code === "40P01" || code === "40001") return { ok: false, code: "reservation_changed" };
    throw error;
  }
}
