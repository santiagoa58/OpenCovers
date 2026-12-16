import { Hono } from "hono";
import { db } from "../db/client";
import { addVenueKey, listVenueKeys, revokeVenueKey } from "../lib/api-keys";
import { sendError } from "./send-error";
import { adminOnly, creatorId } from "./staff-auth";
import { venueKeyRevokeSchema, venueKeySchema } from "./admin-schemas";
import type { AppEnv } from "./types";

export const venueKeyRoutes = new Hono<AppEnv>();

venueKeyRoutes.get("/v1/venues/:venueId/keys", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const keys = await listVenueKeys(db, venueId);
  return c.json({ keys });
});

venueKeyRoutes.post("/v1/venues/:venueId/keys", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const parsed = venueKeySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  await addVenueKey(db, venueId, body.key, body.principal, body.role, await creatorId(c));
  const keys = await listVenueKeys(db, venueId);
  return c.json({ keys }, 201);
});

venueKeyRoutes.delete("/v1/venues/:venueId/keys", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const parsed = venueKeyRevokeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  await revokeVenueKey(db, venueId, body.hash);
  const keys = await listVenueKeys(db, venueId);
  return c.json({ keys });
});
