import { Hono } from "hono";
import { db } from "../db/client";
import { listVenuesForUser } from "../lib/memberships";
import { isCreator, mayCreateVenue, signupMode, transferCreator } from "../lib/signup";
import { isValidTimeZone } from "../lib/time";
import { createVenue } from "../lib/venue";
import { createVenueSchema, transferCreatorSchema } from "./admin-schemas";
import { sendError } from "./send-error";
import { sessionUser } from "./staff-auth";
import type { AppEnv } from "./types";

export const accountRoutes = new Hono<AppEnv>();

accountRoutes.get("/v1/venues", async (c) => {
  const user = await sessionUser(c);
  if (!user) return sendError(c, "unauthorized");
  const venues = await listVenuesForUser(db, user.id);
  return c.json({ venues });
});

accountRoutes.get("/v1/account", async (c) => {
  if (c.req.header("apikey")) return sendError(c, "forbidden");
  const user = await sessionUser(c);
  if (!user) return sendError(c, "unauthorized");
  return c.json({ account: { userId: user.id, isCreator: await isCreator(db, user.id) } });
});

accountRoutes.post("/v1/account/transfer-creator", async (c) => {
  if (c.req.header("apikey")) return sendError(c, "forbidden");
  const user = await sessionUser(c);
  if (!user) return sendError(c, "unauthorized");
  const parsed = transferCreatorSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  const result = await transferCreator(db, user.id, body.userId);
  if (!result.ok) return sendError(c, result.code);
  return c.json({ creator: result.creator });
});

accountRoutes.post("/v1/venues", async (c) => {
  const user = await sessionUser(c);
  if (!user) return sendError(c, "unauthorized");
  if (!(await mayCreateVenue(db, signupMode(), user.id))) {
    return sendError(c, "venue_creation_closed");
  }
  const parsed = createVenueSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  // Venue creation has historically treated null as the default UTC timezone.
  const timezone = body.timezone ?? undefined;
  if (timezone !== undefined && !isValidTimeZone(timezone)) return sendError(c, "invalid_request");
  const { id } = await createVenue(db, user.id, { name: body.name, timezone, locale: body.locale });
  return c.json({ venue: { id, name: body.name } }, 201);
});
