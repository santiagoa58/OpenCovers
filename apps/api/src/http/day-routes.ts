import { Hono } from "hono";
import { db } from "../db/client";
import { getEvents, getEventsWatermark, getFloorPlan, getPacing, listByDate } from "../lib/reservations";
import { isCalendarDate } from "../lib/time";
import { toApi } from "./reservation-view";
import { sendError } from "./send-error";
import type { AppEnv } from "./types";

export const dayRoutes = new Hono<AppEnv>();

dayRoutes.get("/v1/venues/:venueId/agenda", async (c) => {
  const venueId = c.req.param("venueId");
  const date = c.req.query("date");
  if (!date || !isCalendarDate(date)) return sendError(c, "invalid_request");
  const reservations = await listByDate(db, venueId, date);
  return c.json({ reservations: reservations.map((r) => toApi(r, venueId)) });
});

dayRoutes.get("/v1/venues/:venueId/events", async (c) => {
  const venueId = c.req.param("venueId");
  const cursor = c.req.query("cursor");
  let afterId = 0;
  if (cursor) {
    const prefix = `${venueId}:`;
    if (!cursor.startsWith(prefix)) return sendError(c, "invalid_request");
    afterId = parseInt(cursor.slice(prefix.length), 10);
    if (Number.isNaN(afterId)) return sendError(c, "invalid_request");
  }
  // TODO(events): `limit` is not validated. `limit=abc` is NaN and fails in SQL (a 500), `-1` fails too, and a huge value
  // reads the whole feed; a cursor such as `venue:-5` or `venue:12abc` is accepted. Require positive integers and cap the limit.
  const limit = parseInt(c.req.query("limit") ?? "100", 10);
  const watermark = await getEventsWatermark(db, venueId);
  if (afterId > 0 && watermark > 0 && afterId < watermark) {
    return sendError(c, "expired_cursor");
  }
  const events = await getEvents(db, venueId, afterId, limit);
  const lastId = events.length > 0 ? events[events.length - 1].id : afterId;
  return c.json({
    events: events.map((e) => ({ ...e, id: String(e.id) })),
    nextCursor: `${venueId}:${lastId}`,
  });
});

dayRoutes.get("/v1/venues/:venueId/floor", async (c) => {
  const venueId = c.req.param("venueId");
  const date = c.req.query("date");
  const time = c.req.query("time");
  if ((date !== undefined && !isCalendarDate(date)) || (time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
    return sendError(c, "invalid_request");
  }
  // No date and time is the live room (ADR-0028): the venue's clock, and seated parties stay until their visit ends.
  const tables = await getFloorPlan(db, venueId, date, time);
  return c.json({ tables, live: date === undefined && time === undefined });
});

dayRoutes.get("/v1/venues/:venueId/pacing", async (c) => {
  const venueId = c.req.param("venueId");
  const date = c.req.query("date");
  if (!date || !isCalendarDate(date)) return sendError(c, "invalid_request");
  const pacing = await getPacing(db, venueId, date);
  return c.json({ pacing });
});
