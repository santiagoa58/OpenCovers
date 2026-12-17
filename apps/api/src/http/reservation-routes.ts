import { Hono } from "hono";
import { db } from "../db/client";
import { notifyReservation } from "../lib/notifications";
import { getReservationTrace } from "../lib/reservation-trace";
import {
  cancelReservation,
  createReservation,
  deleteReservation,
  getReservation,
  listByPrincipal,
  modifyReservation,
  searchReservations,
  setStatus,
  walkIn,
} from "../lib/reservations";
import { reissueLink } from "../lib/self-service";
import { sendError } from "./send-error";
import { adminOnly } from "./staff-auth";
import { staffModifySchema, staffReservationSchema, staffStatusSchema, staffWalkInSchema } from "./staff-reservation-schemas";
import type { AppEnv } from "./types";
import { toApi, writeResponse } from "./reservation-view";

export const reservationRoutes = new Hono<AppEnv>();

reservationRoutes.post("/v1/venues/:venueId/reservations", async (c) => {
  const venueId = c.req.param("venueId");
  const key = c.req.header("Idempotency-Key");
  if (!key) return sendError(c, "invalid_request");
  const parsed = staffReservationSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  const result = await createReservation(
    db,
    venueId,
    {
      date: body.date,
      time: body.time,
      partySize: body.partySize,
      tableIds: body.tables,
      zone: typeof body.zone === "string" ? body.zone : undefined,
      guestName: body.guest?.name,
      guestContact: body.guest?.contact,
      consent: body.guest?.consent,
      rating: body.rating,
      commentary: body.commentary,
      reconfirmation: body.reconfirmation,
      bookedVia: c.get("principal") as string,
      basis: "service",
      ownerPrincipal: c.get("principal") as string,
      origin: c.get("origin"),
    },
    key,
  );
  if (result.ok) {
    void notifyReservation(db, venueId, result.id, result.version, "confirmation");
    void notifyReservation(db, venueId, result.id, result.version, "notice");
  }
  return writeResponse(c, result, venueId);
});

reservationRoutes.post("/v1/venues/:venueId/reservations/walk-in", async (c) => {
  const venueId = c.req.param("venueId");
  const key = c.req.header("Idempotency-Key");
  if (!key) return sendError(c, "invalid_request");
  const parsed = staffWalkInSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  const result = await walkIn(
    db,
    venueId,
    {
      date: typeof body.date === "string" ? body.date : undefined,
      time: typeof body.time === "string" ? body.time : undefined,
      partySize: body.partySize,
      tableIds: Array.isArray(body.tables) ? body.tables : undefined,
      zone: typeof body.zone === "string" ? body.zone : undefined,
      guestName: body.guest?.name,
      guestContact: body.guest?.contact,
      consent: body.guest?.consent,
      rating: body.rating,
      commentary: body.commentary,
      bookedVia: c.get("principal") as string,
      origin: c.get("origin"),
      basis: "service",
      ownerPrincipal: c.get("principal") as string,
    },
    key,
  );
  if (result.ok) {
    void notifyReservation(db, venueId, result.id, result.version, "confirmation");
    void notifyReservation(db, venueId, result.id, result.version, "notice");
  }
  return writeResponse(c, result, venueId);
});

reservationRoutes.post("/v1/venues/:venueId/reservations/:id/modify", async (c) => {
  const venueId = c.req.param("venueId");
  const id = c.req.param("id");
  const key = c.req.header("Idempotency-Key");
  if (!key) return sendError(c, "invalid_request");
  const parsed = staffModifySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  if (Object.keys(body).length === 0 || (Object.keys(body).length === 1 && body.guest && Object.keys(body.guest).length === 0)) {
    return sendError(c, "invalid_request");
  }
  const result = await modifyReservation(
    db,
    venueId,
    id,
    { date: body.date, time: body.time, guestName: body.guest?.name, partySize: body.partySize, tableIds: body.tables, consent: body.guest?.consent, rating: body.rating, commentary: body.commentary, reconfirmation: body.reconfirmation, origin: c.get("origin") },
    key,
  );
  // A guest is told when the date, time or party size changed. Another table is the restaurant's own matter (C85).
  if (result.ok && result.guestDetailsChanged) {
    void notifyReservation(db, venueId, result.id, result.version, "confirmation");
  }
  return writeResponse(c, result, venueId);
});

reservationRoutes.post("/v1/venues/:venueId/reservations/:id/cancel", async (c) => {
  const venueId = c.req.param("venueId");
  const id = c.req.param("id");
  const key = c.req.header("Idempotency-Key");
  if (!key) return sendError(c, "invalid_request");
  const result = await cancelReservation(db, venueId, id, key, c.get("origin"));
  if (!result.ok) return sendError(c, result.code);
  const reservation = await getReservation(db, venueId, id);
  if (!reservation) return sendError(c, "reservation_not_found");
  void notifyReservation(db, venueId, id, reservation.version, "cancellation");
  return c.json(toApi(reservation, venueId), 200);
});

// Irreversible, so admin only, as erasure is (C91, ADR-0037). Only a cancelled or no-show reservation goes.
reservationRoutes.delete("/v1/venues/:venueId/reservations/:id", adminOnly, async (c) => {
  const key = c.req.header("Idempotency-Key");
  if (!key) return sendError(c, "invalid_request");
  const result = await deleteReservation(db, c.req.param("venueId"), c.req.param("id"), key, c.get("origin"));
  if (!result.ok) return sendError(c, result.code);
  return c.json({ id: result.id, version: result.version });
});

// The only staff route that returns a self-service token (ADR-0017). The read role is refused by the middleware.
reservationRoutes.post("/v1/venues/:venueId/reservations/:id/self-service-link", async (c) => {
  c.header("Cache-Control", "no-store");
  const key = c.req.header("Idempotency-Key");
  if (!key) return sendError(c, "invalid_request");
  const result = await reissueLink(db, c.req.param("venueId"), c.req.param("id"), key);
  if (!result.ok) return sendError(c, result.code);
  return c.json({ selfServiceToken: result.link.token, linkExpiresAt: result.link.expiresAt.toISOString() });
});

reservationRoutes.post("/v1/venues/:venueId/reservations/:id/status", async (c) => {
  const venueId = c.req.param("venueId");
  const id = c.req.param("id");
  const key = c.req.header("Idempotency-Key");
  if (!key) return sendError(c, "invalid_request");
  const parsed = staffStatusSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  const result = await setStatus(db, venueId, id, body.status, key, c.get("origin"));
  return writeResponse(c, result, venueId);
});

reservationRoutes.get("/v1/venues/:venueId/reservations/search", async (c) => {
  const venueId = c.req.param("venueId");
  const dateStart = c.req.query("dateStart");
  const dateEnd = c.req.query("dateEnd");
  if (!dateStart || !dateEnd) return sendError(c, "invalid_request");
  const statuses = c.req.queries("status");
  const reservations = await searchReservations(
    db,
    venueId,
    dateStart,
    dateEnd,
    statuses && statuses.length > 0 ? statuses : undefined,
  );
  return c.json({ reservations: reservations.map((r) => toApi(r, venueId)) });
});

reservationRoutes.get("/v1/venues/:venueId/reservations/:id", async (c) => {
  const venueId = c.req.param("venueId");
  const id = c.req.param("id");
  const reservation = await getReservation(db, venueId, id);
  if (!reservation) return sendError(c, "reservation_not_found");
  return c.json(toApi(reservation, venueId));
});

reservationRoutes.get("/v1/venues/:venueId/reservations/:id/trace", async (c) => {
  const trace = await getReservationTrace(db, c.req.param("venueId"), c.req.param("id"));
  if (!trace) return sendError(c, "reservation_not_found");
  return c.json(trace);
});

reservationRoutes.get("/v1/venues/:venueId/reservations", async (c) => {
  const venueId = c.req.param("venueId");
  const principal = c.get("principal") as string;
  const reservations = await listByPrincipal(db, venueId, principal);
  return c.json({ reservations: reservations.map((r) => toApi(r, venueId)) });
});
