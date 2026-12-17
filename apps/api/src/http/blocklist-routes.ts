import { Hono, type MiddlewareHandler } from "hono";
import { db } from "../db/client";
import {
  addToBlocklist,
  BLOCKLIST_DEFAULT_LIMIT,
  BLOCKLIST_MAX_LIMIT,
  blocklistKeys,
  decodeBlocklistCursor,
  encodeBlocklistCursor,
  lookupBlocklist,
  pageBlocklist,
  parseBlocklistSubject,
  removeFromBlocklist,
  type BlocklistCursor,
} from "../lib/blocklist";
import { blocklistAddSchema, blocklistSubjectSchema } from "./admin-schemas";
import { sendError } from "./send-error";
import { adminOnly, sessionUser, staffSessionOnly } from "./staff-auth";
import type { AppEnv } from "./types";

export const blocklistRoutes = new Hono<AppEnv>();

// ADR-0018. A contact travels only in a request body, so these routes refuse
// any query parameter they do not define.
const queryOnly =
  (...allowed: string[]): MiddlewareHandler<AppEnv> =>
  async (c, next) => {
    if (Object.keys(c.req.queries()).some((name) => !allowed.includes(name))) {
      return sendError(c, "invalid_request");
    }
    await next();
  };

const BLOCKLIST = "/v1/venues/:venueId/blocklist";

blocklistRoutes.get(BLOCKLIST, adminOnly, staffSessionOnly, queryOnly("limit", "cursor"), async (c) => {
  const venueId = c.req.param("venueId");
  const limitRaw = c.req.query("limit") ?? String(BLOCKLIST_DEFAULT_LIMIT);
  const limit = Number(limitRaw);
  if (!/^\d+$/.test(limitRaw) || limit < 1 || limit > BLOCKLIST_MAX_LIMIT) {
    return sendError(c, "invalid_request");
  }
  const cursor = c.req.query("cursor");
  let after: BlocklistCursor | undefined;
  if (cursor) {
    const decoded = decodeBlocklistCursor(venueId, cursor);
    if (!decoded) return sendError(c, "invalid_request");
    after = decoded;
  }
  const page = await pageBlocklist(db, blocklistKeys, venueId, { limit, after });
  if (!page.ok) return sendError(c, page.code);
  return c.json({
    entries: page.entries,
    nextCursor: page.next ? encodeBlocklistCursor(venueId, page.next) : null,
  });
});

blocklistRoutes.post(BLOCKLIST, adminOnly, staffSessionOnly, queryOnly(), async (c) => {
  const user = await sessionUser(c);
  if (!user) return sendError(c, "unauthorized");
  const parsed = blocklistAddSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const subject = parseBlocklistSubject(parsed.data);
  if (!subject) return sendError(c, "invalid_request");
  const result = await addToBlocklist(
    db, blocklistKeys, c.req.param("venueId"), user.id, subject, parsed.data.reason ?? null,
  );
  if (!result.ok) return sendError(c, result.code);
  return c.json({ entries: result.entries, bookedReservations: result.bookedReservations });
});

blocklistRoutes.post(`${BLOCKLIST}/lookup`, adminOnly, staffSessionOnly, queryOnly(), async (c) => {
  const parsed = blocklistSubjectSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const subject = parseBlocklistSubject(parsed.data);
  if (!subject) return sendError(c, "invalid_request");
  const result = await lookupBlocklist(db, blocklistKeys, c.req.param("venueId"), subject);
  if (!result.ok) return sendError(c, result.code);
  return c.json({ entries: result.entries });
});

blocklistRoutes.delete(`${BLOCKLIST}/:entryId`, adminOnly, staffSessionOnly, queryOnly(), async (c) => {
  const user = await sessionUser(c);
  if (!user) return sendError(c, "unauthorized");
  const result = await removeFromBlocklist(
    db,
    blocklistKeys,
    c.req.param("venueId"),
    user.id,
    c.req.param("entryId"),
  );
  if (!result.ok) return sendError(c, result.code);
  return c.json({ entry: result.entry });
});
