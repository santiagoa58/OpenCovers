import { Hono } from "hono";
import { db } from "../db/client";
import { notifyReservation } from "../lib/notifications";
import { getReservation } from "../lib/reservations";
import { isCalendarDate } from "../lib/time";
import { addWaitlist, cancelWaitlist, listWaitlist, seatWaitlist, unseatWaitlist } from "../lib/waitlist";
import { toApi } from "./reservation-view";
import { sendError } from "./send-error";
import { staffWaitlistSchema } from "./staff-reservation-schemas";
import type { AppEnv } from "./types";

export const waitlistRoutes = new Hono<AppEnv>();

waitlistRoutes.get("/v1/venues/:venueId/waitlist", async (c) => {
  const venueId = c.req.param("venueId");
  const date = c.req.query("date");
  if (date !== undefined && !isCalendarDate(date)) return sendError(c, "invalid_request");
  const entries = await listWaitlist(db, venueId, date);
  return c.json({ entries });
});

waitlistRoutes.post("/v1/venues/:venueId/waitlist", async (c) => {
  const venueId = c.req.param("venueId");
  const parsed = staffWaitlistSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  const result = await addWaitlist(
    db,
    venueId,
    {
      partySize: body.partySize,
      zone: typeof body.zone === "string" ? body.zone : undefined,
      guestName: body.guest?.name,
      guestContact: body.guest?.contact,
    },
    c.req.header("Idempotency-Key") || undefined,
  );
  if (!result.ok) return sendError(c, result.code);
  const entries = await listWaitlist(db, venueId);
  return c.json({ entries }, 201);
});

waitlistRoutes.post("/v1/venues/:venueId/waitlist/:id/seat", async (c) => {
  const venueId = c.req.param("venueId");
  const id = c.req.param("id");
  const key = c.req.header("Idempotency-Key");
  if (!key) return sendError(c, "invalid_request");
  const result = await seatWaitlist(db, venueId, id, key, c.get("origin"));
  if (!result.ok) return sendError(c, result.code);
  const reservation = await getReservation(db, venueId, result.reservationId);
  if (!reservation) return sendError(c, "reservation_not_found");
  void notifyReservation(db, venueId, result.reservationId, reservation.version, "confirmation");
  void notifyReservation(db, venueId, result.reservationId, reservation.version, "notice");
  return c.json(toApi(reservation, venueId), 200);
});

// The undo of a seat (C80, ADR-0029). The guest is told nothing: the walk-in is cancelled, but the party still waits.
waitlistRoutes.post("/v1/venues/:venueId/waitlist/:id/unseat", async (c) => {
  const venueId = c.req.param("venueId");
  const id = c.req.param("id");
  const key = c.req.header("Idempotency-Key");
  if (!key) return sendError(c, "invalid_request");
  const result = await unseatWaitlist(db, venueId, id, key, c.get("origin"));
  if (!result.ok) return sendError(c, result.code);
  const entries = await listWaitlist(db, venueId);
  return c.json({ entries });
});

waitlistRoutes.post("/v1/venues/:venueId/waitlist/:id/cancel", async (c) => {
  const venueId = c.req.param("venueId");
  const id = c.req.param("id");
  const result = await cancelWaitlist(db, venueId, id, c.req.header("Idempotency-Key") || undefined);
  if (!result.ok) return sendError(c, result.code);
  const entries = await listWaitlist(db, venueId);
  return c.json({ entries });
});
