import { Hono } from "hono";
import { db } from "../db/client";
import { createInvitation, isInvitationEmail, listInvitations, revokeInvitation } from "../lib/invitations";
import { changeMemberRole, listMembers, removeMember } from "../lib/members";
import {
  AUDIT_MAX_LIMIT,
  AUDIT_DEFAULT_LIMIT,
  decodeAuditCursor,
  encodeAuditCursor,
  listMembershipAudit,
} from "../lib/membership-audit";
import { invitationSchema, roleChangeSchema } from "./admin-schemas";
import { sendError } from "./send-error";
import { adminOnly, sessionUser, staffSessionOnly } from "./staff-auth";
import type { AppEnv } from "./types";

export const memberRoutes = new Hono<AppEnv>();

memberRoutes.get("/v1/venues/:venueId/invitations", adminOnly, staffSessionOnly, async (c) => {
  const invitations = await listInvitations(db, c.req.param("venueId"));
  return c.json({ invitations });
});

memberRoutes.post("/v1/venues/:venueId/invitations", adminOnly, staffSessionOnly, async (c) => {
  const user = await sessionUser(c);
  if (!user) return sendError(c, "unauthorized");
  const parsed = invitationSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  if (body.email !== undefined && !isInvitationEmail(body.email)) return sendError(c, "invalid_request");
  const { invitation, token } = await createInvitation(db, c.req.param("venueId"), user.id, {
    role: body.role,
    email: body.email,
    expiresInHours: body.expiresInHours,
  });
  return c.json({ invitation: { ...invitation, token } }, 201);
});

memberRoutes.delete("/v1/venues/:venueId/invitations/:invitationId", adminOnly, staffSessionOnly, async (c) => {
  const user = await sessionUser(c);
  if (!user) return sendError(c, "unauthorized");
  const result = await revokeInvitation(
    db,
    c.req.param("venueId"),
    c.req.param("invitationId"),
    user.id,
  );
  if (!result.ok) return sendError(c, result.code);
  return c.json({ invitation: result.invitation });
});

memberRoutes.get("/v1/venues/:venueId/members", adminOnly, staffSessionOnly, async (c) => {
  const members = await listMembers(db, c.req.param("venueId"));
  return c.json({ members });
});

memberRoutes.patch("/v1/venues/:venueId/members/:userId", adminOnly, staffSessionOnly, async (c) => {
  const user = await sessionUser(c);
  if (!user) return sendError(c, "unauthorized");
  const parsed = roleChangeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  const result = await changeMemberRole(
    db,
    c.req.param("venueId"),
    user.id,
    c.req.param("userId"),
    body.role,
  );
  if (!result.ok) return sendError(c, result.code);
  return c.json({ member: result.member });
});

memberRoutes.delete("/v1/venues/:venueId/members/:userId", adminOnly, staffSessionOnly, async (c) => {
  const user = await sessionUser(c);
  if (!user) return sendError(c, "unauthorized");
  const result = await removeMember(db, c.req.param("venueId"), user.id, c.req.param("userId"));
  if (!result.ok) return sendError(c, result.code);
  return c.json({ member: result.member, revoked: result.revoked });
});

memberRoutes.get("/v1/venues/:venueId/audit", adminOnly, async (c) => {
  const venueId = c.req.param("venueId");
  const limitRaw = c.req.query("limit") ?? String(AUDIT_DEFAULT_LIMIT);
  const limit = Number(limitRaw);
  if (!/^\d+$/.test(limitRaw) || limit < 1 || limit > AUDIT_MAX_LIMIT) {
    return sendError(c, "invalid_request");
  }
  const cursor = c.req.query("cursor");
  let after: number | undefined;
  if (cursor) {
    const decoded = decodeAuditCursor(venueId, cursor);
    if (decoded === null) return sendError(c, "invalid_request");
    after = decoded;
  }
  const page = await listMembershipAudit(db, venueId, { after, limit });
  return c.json({
    entries: page.entries,
    nextCursor: page.next === null ? null : encodeAuditCursor(venueId, page.next),
  });
});
