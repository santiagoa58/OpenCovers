import { Hono } from "hono";
import { db } from "../db/client";
import { getConfig, setConfig } from "../lib/venue";
import { getProfile, parseProfileInput, setProfile } from "../lib/public-profile";
import { getOnlineBooking, parseOnlineBookingInput, rotateBookingKey, setOnlineBooking } from "../lib/online-booking";
import { createWebhook, deleteWebhook, listWebhooks, webhookPolicyFromEnv } from "../lib/webhooks";
import { toCountryCode } from "../lib/contact";
import { parseTurnTimes } from "../lib/turn-times";
import { venueConfigSchema, webhookCreateSchema, type VenueConfigBody } from "./venue-settings-schemas";
import { parseBlockedDates } from "../lib/booking-policy";
import type { AppEnv } from "./types";
import { sendError } from "./send-error";
import { adminOnly, creatorId } from "./staff-auth";

/** Settings routes share the venue's auth and error semantics, with no UI dependencies. */
export const venueSettingsRoutes = new Hono<AppEnv>();

venueSettingsRoutes.get("/v1/venues/:venueId/config", async (c) => {
  const venueId = c.req.param("venueId");
  const config = await getConfig(db, venueId);
  if (!config) return sendError(c, "venue_not_found");
  return c.json(config);
});

/**
 * The fields of a config write that are more than their shape, normalized only when supplied. Null when one is
 * invalid. Omitting a field preserves its current value; explicit null is supported only for nullable settings.
 */
function normalizedConfig(body: VenueConfigBody) {
  const phoneCountry = phoneCountryOf(body.phoneCountry);
  if (phoneCountry === null && body.phoneCountry !== null) return null;
  // Empty arrays clear schedules; invalid arrays never reach the database.
  const turnTimes = body.turnTimes === undefined ? undefined : parseTurnTimes(body.turnTimes);
  if (turnTimes === null) return null;
  const blockedDates = body.blockedDates === undefined ? undefined : parseBlockedDates(body.blockedDates);
  if (blockedDates === null) return null;
  return { ...body, ...(turnTimes && { turnTimes }), phoneCountry, blockedDates };
}

function phoneCountryOf(value: string | null | undefined) {
  if (value === undefined || value === null) return value;
  return toCountryCode(value);
}

venueSettingsRoutes.put("/v1/venues/:venueId/config", adminOnly, async (c) => {
  const parsed = venueConfigSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || Object.keys(parsed.data).length === 0) return sendError(c, "invalid_request");
  const config = normalizedConfig(parsed.data);
  if (!config) return sendError(c, "invalid_request");
  const result = await setConfig(db, c.req.param("venueId"), config);
  if (!result.ok) return sendError(c, result.code);
  return c.json(result.config);
});

venueSettingsRoutes.get("/v1/venues/:venueId/public-profile", async (c) => {
  const profile = await getProfile(db, c.req.param("venueId"));
  if (!profile) return sendError(c, "venue_not_found");
  return c.json(profile);
});

venueSettingsRoutes.put("/v1/venues/:venueId/public-profile", adminOnly, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return sendError(c, "invalid_request");
  }
  const input = parseProfileInput(body);
  if (!input) return sendError(c, "invalid_request");
  const result = await setProfile(db, c.req.param("venueId"), input);
  if (!result.ok) return sendError(c, result.code);
  return c.json(result.profile);
});

venueSettingsRoutes.get("/v1/venues/:venueId/online-booking", async (c) => {
  const settings = await getOnlineBooking(db, c.req.param("venueId"));
  if (!settings) return sendError(c, "venue_not_found");
  return c.json(settings);
});

venueSettingsRoutes.put("/v1/venues/:venueId/online-booking", adminOnly, async (c) => {
  const body = await c.req.json().catch(() => null);
  const input = parseOnlineBookingInput(body);
  if (!input) return sendError(c, "invalid_request");
  const result = await setOnlineBooking(db, c.req.param("venueId"), input);
  if (!result.ok) return sendError(c, result.code);
  return c.json({ ...result.settings, warnings: result.warnings });
});

venueSettingsRoutes.post("/v1/venues/:venueId/online-booking/rotate-key", adminOnly, async (c) => {
  const result = await rotateBookingKey(db, c.req.param("venueId"));
  if (!result.ok) return sendError(c, result.code);
  return c.json(result.settings);
});

venueSettingsRoutes.get("/v1/venues/:venueId/webhooks", async (c) => {
  if (c.get("role") === "read") return sendError(c, "forbidden");
  const webhooks = await listWebhooks(db, c.req.param("venueId"));
  return c.json({ webhooks });
});

venueSettingsRoutes.post("/v1/venues/:venueId/webhooks", async (c) => {
  const venueId = c.req.param("venueId");
  const parsed = webhookCreateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const result = await createWebhook(
    db,
    venueId,
    parsed.data.url,
    webhookPolicyFromEnv(),
    await creatorId(c),
  );
  if (!result.ok) return sendError(c, result.code);
  return c.json(result.webhook, 201);
});

venueSettingsRoutes.delete("/v1/venues/:venueId/webhooks/:webhookId", async (c) => {
  const venueId = c.req.param("venueId");
  const deleted = await deleteWebhook(db, venueId, c.req.param("webhookId"));
  if (!deleted) return sendError(c, "webhook_not_found");
  const webhooks = await listWebhooks(db, venueId);
  return c.json({ webhooks });
});
