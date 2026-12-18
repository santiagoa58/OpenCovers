import { Hono } from "hono";
import { db } from "../db/client";
import { sendError } from "./send-error";
import { floorItemSchema, floorItemLayoutSchema, tableSchema, tableLayoutSchema, serviceSchema } from "./room-schemas";
import { addFloorItem, deleteFloorItem, listFloorItems, updateFloorItemLayout } from "../lib/floor-items";
import { deleteService, deleteTable, listServices, listTables, parseDays, updateTableLayout, upsertService, upsertTable } from "../lib/catalog";
import { adminOnly } from "./staff-auth";
import type { AppEnv } from "./types";

/** Floor items, tables and services of a venue; reads for the whole team, writes for Admin. */
export const roomRoutes = new Hono<AppEnv>();

roomRoutes.get("/v1/venues/:venueId/floor-items", async (c) => {
  const venueId = c.req.param("venueId");
  const items = await listFloorItems(db, venueId);
  return c.json({ items });
});

roomRoutes.post("/v1/venues/:venueId/floor-items", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const parsed = floorItemSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const item = await addFloorItem(db, venueId, parsed.data);
  const items = await listFloorItems(db, venueId);
  return c.json({ items, item }, 201);
});

roomRoutes.delete("/v1/venues/:venueId/floor-items/:itemId", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const itemId = c.req.param("itemId");
  await deleteFloorItem(db, venueId, itemId);
  const items = await listFloorItems(db, venueId);
  return c.json({ items });
});

roomRoutes.patch("/v1/venues/:venueId/floor-items/:itemId", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const itemId = c.req.param("itemId");
  const parsed = floorItemLayoutSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data).length === 0) return sendError(c, "invalid_request");
  // TODO(floor): an unknown item id, or one of another venue, changes nothing and still answers 200 with the list. A
  // request for something not in this venue should return not found (same for the delete above and the table patch).
  await updateFloorItemLayout(db, venueId, itemId, parsed.data);
  const items = await listFloorItems(db, venueId);
  return c.json({ items });
});

roomRoutes.get("/v1/venues/:venueId/tables", async (c) => {
  const venueId = c.req.param("venueId");
  const tables = await listTables(db, venueId);
  return c.json({ tables });
});

roomRoutes.post("/v1/venues/:venueId/tables", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const parsed = tableSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const written = await upsertTable(db, venueId, parsed.data);
  if (!written.ok) return sendError(c, written.code);
  const tables = await listTables(db, venueId);
  return c.json({ tables });
});

roomRoutes.delete("/v1/venues/:venueId/tables/:tableId", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const tableId = c.req.param("tableId");
  const removed = await deleteTable(db, venueId, tableId);
  if (!removed.ok) {
    const { reservations, nextDate } = removed;
    const message =
      reservations === 1
        ? `1 reservation still holds this table. It is on ${nextDate}.`
        : `${reservations} reservations still hold this table. The next one is on ${nextDate}.`;
    return sendError(c, removed.code, { message, details: { reservations, nextDate } });
  }
  const tables = await listTables(db, venueId);
  return c.json({ tables });
});

roomRoutes.patch("/v1/venues/:venueId/tables/:tableId", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const tableId = c.req.param("tableId");
  const parsed = tableLayoutSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data).length === 0) return sendError(c, "invalid_request");
  await updateTableLayout(db, venueId, tableId, parsed.data);
  const tables = await listTables(db, venueId);
  return c.json({ tables });
});

roomRoutes.get("/v1/venues/:venueId/services", async (c) => {
  const venueId = c.req.param("venueId");
  const services = await listServices(db, venueId);
  return c.json({ services });
});

roomRoutes.post("/v1/venues/:venueId/services", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const parsed = serviceSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const input = parsed.data;
  if (input.days !== undefined) {
    // Normalize weekday order and reject duplicates only when days were supplied.
    const days = parseDays(input.days);
    if (days === null) return sendError(c, "invalid_request");
    input.days = days;
  }
  const upserted = await upsertService(db, venueId, input);
  if (!upserted.ok) return sendError(c, upserted.code);
  const services = await listServices(db, venueId);
  return c.json({ services });
});

roomRoutes.delete("/v1/venues/:venueId/services/:name", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const name = c.req.param("name");
  await deleteService(db, venueId, name);
  const services = await listServices(db, venueId);
  return c.json({ services });
});
