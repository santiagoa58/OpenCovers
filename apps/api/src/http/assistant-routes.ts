import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { MAX_ASSISTANT_ATTACHMENT_BYTES, MAX_ASSISTANT_BODY } from "../lib/assistant/attachments";
import { ASSISTANT_MODELS, defaultAssistantModel } from "../lib/assistant/catalog";
import { layoutProposals } from "../lib/assistant/layout-proposals";
import { assistantEnabled } from "../lib/assistant/model";
import { assistantChat } from "./assistant-chat";
import { assistantGuestList } from "./assistant-guest-list";
import { reservationChanges } from "../lib/assistant/reservation-change-tool";
import { localDateTime } from "../lib/time";
import { assistantChangesPreviewSchema, assistantLayoutPreviewSchema } from "./assistant-schemas";
import { venueApi, venueOf } from "./assistant-venue-api";
import { sendError } from "./send-error";
import { staffSessionOnly } from "./staff-auth";
import type { AppEnv } from "./types";

const attachmentLimit = bodyLimit({ maxSize: MAX_ASSISTANT_BODY, onError: (c) => sendError(c, "assistant_attachment_invalid") });

/**
 * The in-app assistant (ADR-0027). It registers under the venue auth middleware, so a caller is a member of the
 * venue and the chat, a POST, is refused to the `read` role. Session only: an API key has the MCP server.
 * It takes the app because the assistant calls the venue's own routes in process, as the signed-in caller.
 */
export function registerAssistantRoutes(app: Hono<AppEnv>) {
  app.get("/v1/venues/:venueId/assistant", staffSessionOnly, (c) => c.json({ enabled: assistantEnabled() }));
  app.get("/v1/venues/:venueId/assistant/models", staffSessionOnly, async (c) => {
    if (!assistantEnabled()) return sendError(c, "assistant_unavailable");
    c.header("Cache-Control", "no-store");
    return c.json({
      models: ASSISTANT_MODELS.map(({ id, name, documents }) => ({ id, name, documents })),
      defaultModel: defaultAssistantModel()?.id ?? null,
      maxAttachmentBytes: MAX_ASSISTANT_ATTACHMENT_BYTES,
    });
  });
  app.post("/v1/venues/:venueId/assistant/chat", staffSessionOnly, attachmentLimit, (c) => assistantChat(app, c, c.req.param("venueId")));
  app.post("/v1/venues/:venueId/assistant/layout-preview", staffSessionOnly, async (c) => {
    const parsed = assistantLayoutPreviewSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return sendError(c, "invalid_request");
    const venueId = c.req.param("venueId");
    const venue = await venueOf(app, c, venueId);
    if (!venue) return sendError(c, "venue_not_found");
    const layouts = layoutProposals({ api: venueApi(app, c, venueId, ""), timezone: venue.timezone });
    const proposal = await layouts.preview(parsed.data.tool, parsed.data.input);
    return proposal ? c.json(proposal) : sendError(c, "invalid_request");
  });
  // What a proposed change of reservations would do, worked out again for the card: who goes where, or why not.
  app.post("/v1/venues/:venueId/assistant/changes-preview", staffSessionOnly, async (c) => {
    const parsed = assistantChangesPreviewSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return sendError(c, "invalid_request");
    const venueId = c.req.param("venueId");
    const venue = await venueOf(app, c, venueId);
    if (!venue) return sendError(c, "venue_not_found");
    const changes = reservationChanges({ api: venueApi(app, c, venueId, ""), today: localDateTime(new Date(), venue.timezone).date });
    const outcome = await changes.preview(parsed.data.input);
    return outcome ? c.json(outcome) : sendError(c, "invalid_request");
  });
  app.post("/v1/venues/:venueId/assistant/guest-list", staffSessionOnly, attachmentLimit, (c) => assistantGuestList(app, c, c.req.param("venueId")));
}
