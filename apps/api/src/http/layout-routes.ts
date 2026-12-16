import type { Hono, MiddlewareHandler } from "hono";
import { z } from "zod";
import { db } from "../db/client";
import { chooseLayout, dropChoice, layoutChoiceSchema, layoutsSchema, layoutsView, saveLayouts, undoLayouts, type LayoutsResult } from "../lib/layouts";
import { isCalendarDate } from "../lib/time";
import { sendError } from "./send-error";
import type { AppEnv } from "./types";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const versionSchema = z.strictObject({ expectedVersion: z.number().int().min(0) });

/** Floor layouts (ADR-0032). Anyone on the team reads them; Admin and Can edit change them, signed in and never with a key. */
export function registerLayoutRoutes(app: Hono<AppEnv>, staffSessionOnly: MiddlewareHandler<AppEnv>) {
  const answer = (c: Parameters<typeof sendError>[0], result: LayoutsResult) => {
    if (result.ok) return c.json(result.view);
    if (result.code === "layouts_changed") return sendError(c, result.code, { details: { by: result.by } });
    if (result.code === "table_in_use") {
      return sendError(c, result.code, { details: { reservations: result.reservations, nextDate: result.nextDate } });
    }
    return sendError(c, result.code);
  };

  app.get("/v1/venues/:venueId/layouts", async (c) => {
    const { date, time } = c.req.query();
    const asked = date !== undefined || time !== undefined;
    if (asked && !(isCalendarDate(date ?? "") && TIME.test(time ?? ""))) return sendError(c, "invalid_request");
    const view = await db.transaction((tx) => layoutsView(tx, c.req.param("venueId"), new Date(), asked ? { date, time } : undefined), {
      isolationLevel: "repeatable read",
      accessMode: "read only",
    });
    return view ? c.json(view) : sendError(c, "venue_not_found");
  });

  app.put("/v1/venues/:venueId/layouts", staffSessionOnly, async (c) => {
    const parsed = layoutsSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return sendError(c, "invalid_request");
    return answer(c, await saveLayouts(db, c.req.param("venueId"), parsed.data, c.get("principal")));
  });

  app.post("/v1/venues/:venueId/layouts/choices", staffSessionOnly, async (c) => {
    const parsed = layoutChoiceSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return sendError(c, "invalid_request");
    return answer(c, await chooseLayout(db, c.req.param("venueId"), parsed.data, c.get("principal")));
  });

  app.delete("/v1/venues/:venueId/layouts/choices/:choiceId", staffSessionOnly, async (c) => {
    const parsed = versionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return sendError(c, "invalid_request");
    return answer(c, await dropChoice(db, c.req.param("venueId"), c.req.param("choiceId"), parsed.data.expectedVersion, c.get("principal")));
  });

  app.post("/v1/venues/:venueId/layouts/undo", staffSessionOnly, async (c) => {
    const parsed = versionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return sendError(c, "invalid_request");
    return answer(c, await undoLayouts(db, c.req.param("venueId"), parsed.data.expectedVersion, c.get("principal")));
  });
}
