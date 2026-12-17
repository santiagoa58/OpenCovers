import { Hono } from "hono";
import { db } from "../db/client";
import { invitationUsable, redeemInvitation } from "../lib/invitations";
import { invitationTokenSchema } from "./admin-schemas";
import { sendError } from "./send-error";
import { sessionUser } from "./staff-auth";
import type { AppEnv } from "./types";

export const invitationRoutes = new Hono<AppEnv>();

invitationRoutes.post("/v1/invitations/redeem", async (c) => {
  const user = await sessionUser(c);
  if (!user) return sendError(c, "unauthorized");
  const parsed = invitationTokenSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  const membership = await redeemInvitation(db, body.token, user);
  if (!membership) return sendError(c, "invalid_invitation");
  return c.json({ membership });
});

// Whether an invitation link still works, so the staff app can say so before asking for an account. Public like the
// sign-up it precedes, it spends the same budget as a redemption and answers `valid` and nothing else.
invitationRoutes.post("/v1/invitations/check", async (c) => {
  const parsed = invitationTokenSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const body = parsed.data;
  return c.json({ valid: await invitationUsable(db, body.token) });
});
