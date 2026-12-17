import type { Context, MiddlewareHandler } from "hono";
import { db } from "../db/client";
import { authenticate, authenticateAdmin } from "../lib/api-keys";
import { auth } from "../lib/auth";
import { getMembership } from "../lib/memberships";
import { CHANNEL_HEADER, keyOrigin, sessionOrigin, type Origin } from "../lib/origin";
import { sendError } from "./send-error";
import type { AppEnv } from "./types";

export async function sessionUser(c: Context<AppEnv>) {
  const result = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!result) return null;
  return result.user ?? null;
}

// The staff member behind a request, or null when a key made it. Only a
// session names a person, so a key's creations stay unattributed.
export async function creatorId(c: Context<AppEnv>): Promise<string | null> {
  if (c.req.header("apikey")) return null;
  return (await sessionUser(c))?.id ?? null;
}

type Caller = { principal: string; role: string; origin: Origin };

async function callerFromKey(c: Context<AppEnv>, key: string, venueId: string): Promise<Caller | Response> {
  const result = await authenticate(db, key, venueId);
  if (!result.ok) return sendError(c, result.reason === "unauthorized" ? "unauthorized" : "venue_not_found");
  return {
    principal: result.principal,
    role: result.role,
    origin: keyOrigin(result.keyId, c.req.header(CHANNEL_HEADER)),
  };
}

async function callerFromSession(c: Context<AppEnv>, venueId: string): Promise<Caller | Response> {
  const user = await sessionUser(c);
  if (!user) return sendError(c, "unauthorized");
  const membership = await getMembership(db, user.id, venueId);
  if (!membership) return sendError(c, "venue_not_found");
  return { principal: user.email, role: membership.role, origin: sessionOrigin(user.id) };
}

/** Every route under a venue: an API key or a staff session that belongs to the venue; `read` may not write. */
export const venueAuth: MiddlewareHandler<AppEnv, "/v1/venues/:venueId/*"> = async (c, next) => {
  const venueId = c.req.param("venueId");
  const key = c.req.header("apikey");
  const caller = key ? await callerFromKey(c, key, venueId) : await callerFromSession(c, venueId);
  if (caller instanceof Response) return caller;

  const isWrite = ["POST", "PUT", "PATCH", "DELETE"].includes(c.req.method);
  if (isWrite && caller.role === "read") {
    return sendError(c, "forbidden");
  }
  c.set("principal", caller.principal);
  c.set("role", caller.role);
  c.set("origin", caller.origin);
  await next();
};

export const adminOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get("role") !== "admin") return sendError(c, "forbidden");
  await next();
};

export const staffSessionOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.req.header("apikey")) return sendError(c, "forbidden");
  await next();
};

/** The instance admin behind an `apikey` header, for the routes outside any venue. */
export async function authorizeAdmin(c: Context<AppEnv>): Promise<{ principal: string } | Response> {
  const key = c.req.header("apikey");
  if (!key) return sendError(c, "unauthorized");
  const admin = await authenticateAdmin(db, key);
  if (!admin.ok) {
    return sendError(c, admin.reason === "unauthorized" ? "unauthorized" : "forbidden");
  }
  return { principal: admin.principal };
}
