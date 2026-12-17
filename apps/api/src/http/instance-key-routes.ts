import { Hono } from "hono";
import { db } from "../db/client";
import { addKey, listKeys, revokeKey } from "../lib/api-keys";
import { instanceKeyRevokeSchema, instanceKeySchema } from "./admin-schemas";
import { sendError } from "./send-error";
import { authorizeAdmin } from "./staff-auth";
import type { AppEnv } from "./types";

export const instanceKeyRoutes = new Hono<AppEnv>();

instanceKeyRoutes.get("/v1/auth/keys", async (c) => {
  const admin = await authorizeAdmin(c);
  if (admin instanceof Response) return admin;
  const keys = await listKeys(db);
  return c.json({ keys });
});

instanceKeyRoutes.post("/v1/auth/keys", async (c) => {
  const admin = await authorizeAdmin(c);
  if (admin instanceof Response) return admin;
  const parsed = instanceKeySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  const venues = body.venues ?? ["*"];
  await addKey(db, body.key, body.principal, venues, body.role);
  return c.json({ ok: true });
});

instanceKeyRoutes.delete("/v1/auth/keys", async (c) => {
  const admin = await authorizeAdmin(c);
  if (admin instanceof Response) return admin;
  const parsed = instanceKeyRevokeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  await revokeKey(db, body.key);
  return c.json({ ok: true });
});
