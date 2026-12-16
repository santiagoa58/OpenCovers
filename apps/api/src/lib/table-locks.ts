import { and, eq, inArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { tables } from "../db/schema";
import type * as schema from "../db/schema";

type Db = NodePgDatabase<typeof schema>;
type DbTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Serializes table planning per venue until the transaction ends, so a planner reads the allocations the previous
 * plan inserted. Without it concurrent auto-assigns choose the same free tables and the loser gets slot_taken while
 * others are free. Every path that takes it does so before the overbooking lock, never after. Removing a table takes
 * it too (ADR-0030), so a planner never picks a table that is going away.
 */
export async function lockPlanner(tx: DbTx, venueId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`planner:${venueId}`}, 0))`);
}

/**
 * Whether every named table still exists, holding each row until the transaction ends. A write that puts or keeps a
 * reservation on tables calls it first: the removal of a table locks the same row, so it either sees this write's
 * hold and refuses, or finishes first and this returns false (ADR-0030).
 */
export async function tablesExist(tx: DbTx, venueId: string, tableIds: string[]): Promise<boolean> {
  const wanted = [...new Set(tableIds)].sort();
  if (wanted.length === 0) return true;
  const rows = await tx
    .select({ id: tables.id })
    .from(tables)
    .where(and(eq(tables.venueId, venueId), inArray(tables.id, wanted)))
    .orderBy(tables.id)
    .for("share");
  return rows.length === wanted.length;
}
