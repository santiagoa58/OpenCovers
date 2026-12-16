import { and, asc, eq, gte, inArray } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { reservations, services, tableAllocations, tables, venues } from "../db/schema";
import * as schema from "../db/schema";
import { lockPlanner } from "./table-locks";
import { localDateTime, toTimestamp } from "./time";

export type Db = NodePgDatabase<typeof schema>;
type DbTx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export interface TableInfo {
  id: string;
  name: string;
  seats: number;
  zone: string;
  shape: string;
  posX: number;
  posY: number;
  rotation: number;
  /** An extra table: in the room only while a floor layout puts it out (ADR-0032). Absent on every other table. */
  layoutOnly?: true;
}

export interface ServiceInfo {
  name: string;
  openStart: string;
  openEnd: string;
  minPartySize?: number;
  maxPartySize?: number;
  /** ISO weekdays (1 Monday to 7 Sunday) the service opens on, ascending. */
  days: number[];
}

export interface ServiceInput {
  name: string;
  openStart: string;
  openEnd: string;
  minPartySize?: number | null;
  maxPartySize?: number | null;
  days?: number[];
}

export const ALL_DAYS: readonly number[] = [1, 2, 3, 4, 5, 6, 7];

/** A non-empty list of distinct ISO weekdays, 1 to 7. Returns it sorted, or null when invalid. */
export function parseDays(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 7) return null;
  if (!value.every((d) => Number.isInteger(d) && d >= 1 && d <= 7)) return null;
  if (new Set(value).size !== value.length) return null;
  return [...(value as number[])].sort((a, b) => a - b);
}

export async function listTables(db: Db, venueId: string): Promise<TableInfo[]> {
  const rows = await db
    .select()
    .from(tables)
    .where(eq(tables.venueId, venueId))
    .orderBy(tables.name);
  return rows.map((t) => ({
    id: t.id,
    name: t.name,
    seats: t.seats,
    zone: t.zone,
    shape: t.shape,
    posX: t.posX,
    posY: t.posY,
    rotation: t.rotation,
    ...(t.layoutOnly ? { layoutOnly: true as const } : {}),
  }));
}

export async function upsertTable(
  db: Db,
  venueId: string,
  input: { id: string; name: string; seats: number; zone?: string; shape?: string },
): Promise<{ ok: true } | { ok: false; code: "invalid_request" }> {
  return db.transaction(async (tx) => {
    const written = await tx
      .insert(tables)
      .values({
        id: input.id,
        venueId,
        name: input.name,
        seats: input.seats,
        zone: input.zone ?? "",
        shape: input.shape ?? "round",
      })
      .onConflictDoUpdate({
        target: [tables.venueId, tables.id],
        set: {
          name: input.name,
          seats: input.seats,
          zone: input.zone ?? "",
          shape: input.shape ?? "round",
        },
        // An extra table belongs to the floor layouts (ADR-0032), not to the normal plan.
        setWhere: eq(tables.layoutOnly, false),
      })
      .returning({ id: tables.id });
    return written.length ? { ok: true } : { ok: false, code: "invalid_request" };
  });
}

export async function updateTableLayout(
  db: Db,
  venueId: string,
  tableId: string,
  input: { x?: number; y?: number; rotation?: number },
): Promise<void> {
  const set: Record<string, number> = {};
  if (input.x !== undefined) set.posX = input.x;
  if (input.y !== undefined) set.posY = input.y;
  if (input.rotation !== undefined) set.rotation = input.rotation;
  if (Object.keys(set).length === 0) return;
  await db
    .update(tables)
    .set(set)
    .where(and(eq(tables.venueId, venueId), eq(tables.id, tableId), eq(tables.layoutOnly, false)));
}

export type DeleteTableResult =
  | { ok: true }
  /** `reservations` still hold the table, and the first of them is on `nextDate` (venue-local, YYYY-MM-DD). */
  | { ok: false; code: "table_in_use"; reservations: number; nextDate: string };

/** The reservations to come, or of today, that still hold one of `tableIds` (ADR-0030). Null when none does. */
export async function tableHolds(tx: DbTx, venueId: string, tableIds: string[], now: Date, timezone: string) {
  const today = toTimestamp(localDateTime(now, timezone).date, "00:00", timezone);
  const held = await tx
    .selectDistinct({ id: reservations.id, date: reservations.date })
    .from(tableAllocations)
    .innerJoin(reservations, eq(reservations.id, tableAllocations.reservationId))
    .where(
      and(
        eq(tableAllocations.venueId, venueId),
        inArray(tableAllocations.tableId, tableIds),
        eq(tableAllocations.active, true),
        inArray(reservations.status, ["booked", "seated"]),
        gte(tableAllocations.endsAt, today),
      ),
    )
    .orderBy(asc(reservations.date));
  return held.length ? { reservations: held.length, nextDate: held[0].date } : null;
}

/**
 * Removes a table unless a reservation still holds it (C81, ADR-0030): one that is booked or seated and whose table
 * time ends today or later on the venue's clock. Finished and past reservations keep naming the table and do not
 * block. The check and the delete are one transaction. The planner lock keeps an auto-assign from picking the table
 * meanwhile, and the row lock keeps out a write that names it (`tablesExist`), so no booking slips in between.
 */
export async function deleteTable(
  db: Db,
  venueId: string,
  tableId: string,
  opts: { now?: Date } = {},
): Promise<DeleteTableResult> {
  return db.transaction(async (tx) => {
    await lockPlanner(tx, venueId);
    const [table] = await tx
      .select({ id: tables.id })
      .from(tables)
      .where(and(eq(tables.venueId, venueId), eq(tables.id, tableId), eq(tables.layoutOnly, false)))
      .for("update");
    if (!table) return { ok: true };
    const [venue] = await tx.select({ timezone: venues.timezone }).from(venues).where(eq(venues.id, venueId));
    const held = await tableHolds(tx, venueId, [tableId], opts.now ?? new Date(), venue.timezone);
    if (held) return { ok: false, code: "table_in_use", ...held };
    await tx.delete(tables).where(and(eq(tables.venueId, venueId), eq(tables.id, tableId)));
    return { ok: true };
  });
}

export async function listServices(db: Db, venueId: string): Promise<ServiceInfo[]> {
  const rows = await db
    .select()
    .from(services)
    .where(eq(services.venueId, venueId))
    .orderBy(services.openStart);
  return rows.map((s) => ({
    name: s.name,
    openStart: s.openStart,
    openEnd: s.openEnd,
    ...(s.minPartySize !== null ? { minPartySize: s.minPartySize } : {}),
    ...(s.maxPartySize !== null ? { maxPartySize: s.maxPartySize } : {}),
    days: [...s.days].sort((a, b) => a - b),
  }));
}

export async function upsertService(
  db: Db,
  venueId: string,
  input: ServiceInput,
): Promise<{ ok: true } | { ok: false; code: "invalid_request" }> {
  const current = (
    await db
      .select()
      .from(services)
      .where(and(eq(services.venueId, venueId), eq(services.name, input.name)))
      .limit(1)
  )[0];
  const minPartySize = input.minPartySize !== undefined ? input.minPartySize : current?.minPartySize ?? null;
  const maxPartySize = input.maxPartySize !== undefined ? input.maxPartySize : current?.maxPartySize ?? null;
  if (minPartySize !== null && maxPartySize !== null && minPartySize > maxPartySize) {
    return { ok: false, code: "invalid_request" };
  }
  const days = input.days ?? current?.days ?? [...ALL_DAYS];
  const row = { openStart: input.openStart, openEnd: input.openEnd, minPartySize, maxPartySize, days };
  await db.transaction(async (tx) => {
    await tx
      .insert(services)
      .values({ venueId, name: input.name, ...row })
      .onConflictDoUpdate({ target: [services.venueId, services.name], set: row });
  });
  return { ok: true };
}

export async function deleteService(db: Db, venueId: string, name: string): Promise<void> {
  await db
    .delete(services)
    .where(and(eq(services.venueId, venueId), eq(services.name, name)));
}
