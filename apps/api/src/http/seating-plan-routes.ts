import { Hono } from "hono";
import { db } from "../db/client";
import { notifyReservation } from "../lib/notifications";
import { madeByStaff } from "../lib/origin";
import { checkSeatingPlan, seatingCheckSchema } from "../lib/seating-check";
import { applySeatingPlan, seatingPlanSchema } from "../lib/seating-plan";
import { sendError } from "./send-error";
import type { AppEnv } from "./types";

export const seatingPlanRoutes = new Hono<AppEnv>();

seatingPlanRoutes.post("/v1/venues/:venueId/seating-plan", async (c) => {
  const venueId = c.req.param("venueId");
  const key = c.req.header("Idempotency-Key");
  const parsed = seatingPlanSchema.safeParse(await c.req.json().catch(() => null));
  if (!key || !parsed.success) return sendError(c, "invalid_request");
  const result = await applySeatingPlan(db, venueId, parsed.data, key, {
    principal: c.get("principal") as string,
    origin: c.get("origin"),
  });
  // Guest data stays out of it: the caller knows its parties by these ids.
  if (!result.ok) return sendError(c, result.code, result.party && { details: { party: result.party, ...result.details } });
  for (const change of result.changed) {
    if (change.guestDetailsChanged) void notifyReservation(db, venueId, change.id, change.version, "confirmation");
  }
  for (const party of result.created) {
    void notifyReservation(db, venueId, party.id, party.version, "confirmation");
    void notifyReservation(db, venueId, party.id, party.version, "notice");
  }
  const replaced = new Set(parsed.data.cancel.filter((party) => party.replaced).map((party) => party.id));
  for (const party of result.cancelled) {
    if (!replaced.has(party.id)) void notifyReservation(db, venueId, party.id, party.version, "cancellation");
  }
  return c.json({
    applied: true,
    changed: result.changed.map(({ id, version }) => ({ id, version })),
    created: result.created,
    cancelled: result.cancelled,
  });
});

// Reads only, although it is a POST: the plan is too long for a query string (C83).
seatingPlanRoutes.post("/v1/venues/:venueId/seating-plan/check", async (c) => {
  const parsed = seatingCheckSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const result = await checkSeatingPlan(db, c.req.param("venueId"), parsed.data, madeByStaff(c.get("origin")));
  return result.ok ? c.json(result.answer) : sendError(c, result.code);
});
