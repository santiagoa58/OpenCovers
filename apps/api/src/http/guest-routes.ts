import { Hono, type Context } from "hono";
import { db } from "../db/client";
import {
  decodeGuestCursor,
  encodeGuestCursor,
  getGuest,
  listGuests,
  mergeGuest,
  unmergeGuest,
  type GuestCursor,
  type GuestWrite,
} from "../lib/guests";
import { erase } from "../lib/venue";
import { erasureSchema, mergeGuestSchema } from "./admin-schemas";
import { sendError } from "./send-error";
import { adminOnly } from "./staff-auth";
import type { AppEnv } from "./types";

export const guestRoutes = new Hono<AppEnv>();

guestRoutes.get("/v1/venues/:venueId/guests", async (c) => {
  const venueId = c.req.param("venueId");
  const limitRaw = c.req.query("limit") ?? "50";
  const limit = Number(limitRaw);
  if (!/^\d+$/.test(limitRaw) || limit < 1 || limit > 200) return sendError(c, "invalid_request");
  const cursor = c.req.query("cursor");
  let after: GuestCursor | undefined;
  if (cursor) {
    const decoded = decodeGuestCursor(venueId, cursor);
    if (!decoded) return sendError(c, "invalid_request");
    after = decoded;
  }
  const page = await listGuests(db, venueId, {
    contact: c.req.query("contact"),
    namePrefix: c.req.query("name"),
    after,
    limit,
  });
  return c.json({
    guests: page.guests,
    nextCursor: page.next ? encodeGuestCursor(venueId, page.next) : null,
  });
});

guestRoutes.get("/v1/venues/:venueId/guests/:guestId", async (c) => {
  const guest = await getGuest(db, c.req.param("venueId"), c.req.param("guestId"));
  if (!guest) return sendError(c, "guest_not_found");
  return c.json(guest);
});

guestRoutes.post("/v1/venues/:venueId/guests/:guestId/merge", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const key = c.req.header("Idempotency-Key");
  if (!key) return sendError(c, "invalid_request");
  const parsed = mergeGuestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  const result = await mergeGuest(db, venueId, c.req.param("guestId"), body.intoGuestId, key, c.get("principal"));
  return guestResponse(c, result, venueId);
});

guestRoutes.post("/v1/venues/:venueId/guests/:guestId/unmerge", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const result = await unmergeGuest(db, venueId, c.req.param("guestId"), c.get("principal"));
  return guestResponse(c, result, venueId);
});

async function guestResponse(c: Context<AppEnv>, result: GuestWrite, venueId: string) {
  if (!result.ok) return sendError(c, result.code);
  const guest = await getGuest(db, venueId, result.guestId);
  if (!guest) return sendError(c, "guest_not_found");
  return c.json(guest);
}

guestRoutes.post("/v1/venues/:venueId/erasure", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const parsed = erasureSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || (parsed.data.guestId === undefined && parsed.data.principal === undefined)) {
    return sendError(c, "invalid_request");
  }
  const body = parsed.data;
  const result = await erase(db, venueId, body.guestId, body.principal, c.get("principal") as string, c.get("origin"));
  return c.json(result);
});
