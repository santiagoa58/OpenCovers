import { Hono } from "hono";
import { db } from "../db/client";
import { explainSlot, getAvailability, getTableAvailability } from "../lib/reservations";
import { isCalendarDate } from "../lib/time";
import { sendError } from "./send-error";
import type { AppEnv } from "./types";

export const availabilityRoutes = new Hono<AppEnv>();

availabilityRoutes.get("/v1/venues/:venueId/availability", async (c) => {
  const venueId = c.req.param("venueId");
  const date = c.req.query("date");
  const partySizeRaw = c.req.query("partySize");
  if (!date || !isCalendarDate(date) || !partySizeRaw) return sendError(c, "invalid_request");
  // TODO(availability): `parseInt` accepts `0`, `-3` and `3abc`, unlike the explain route's strict `^[1-9]\d*$`. A party
  // of 0 or a negative size is judged as if valid and answers slots as available. Use the same check as explain.
  const partySize = parseInt(partySizeRaw, 10);
  if (Number.isNaN(partySize)) return sendError(c, "invalid_request");
  const availability = await getAvailability(db, venueId, date, partySize);
  return c.json({ availability });
});

availabilityRoutes.get("/v1/venues/:venueId/availability/explain", async (c) => {
  const venueId = c.req.param("venueId");
  const date = c.req.query("date") ?? "";
  const time = c.req.query("time") ?? "";
  const partySizeRaw = c.req.query("partySize") ?? "";
  const zone = c.req.query("zone");
  if (!isCalendarDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !/^[1-9]\d*$/.test(partySizeRaw)) {
    return sendError(c, "invalid_request");
  }
  const explanation = await explainSlot(db, venueId, {
    date,
    time,
    partySize: Number(partySizeRaw),
    zone: zone || undefined,
  });
  if (!explanation) return sendError(c, "venue_not_found");
  return c.json(explanation);
});

availabilityRoutes.get("/v1/venues/:venueId/tables/availability", async (c) => {
  const venueId = c.req.param("venueId");
  const date = c.req.query("date") ?? "";
  const time = c.req.query("time") ?? "";
  const size = c.req.query("partySize") ?? "";
  if (!isCalendarDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !/^[1-9]\d*$/.test(size)) {
    return sendError(c, "invalid_request");
  }
  // A party being moved asks without its own tables in the way.
  const except = c.req.query("except");
  const tables = await getTableAvailability(db, venueId, date, time, Number(size), except || undefined);
  return c.json({ tables });
});
