import { createHash } from "node:crypto";
import type { Context, Hono } from "hono";
import type { VenueAnswer, VenueApi } from "../lib/assistant/venue-api";
import type { AppEnv } from "./types";

/** The session's credentials, and nothing else of the request, for the calls the assistant makes on its behalf. */
function callerHeaders(c: Context<AppEnv>): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of ["cookie", "origin"]) {
    const value = c.req.header(name);
    if (value !== undefined) headers[name] = value;
  }
  return headers;
}

async function answerOf(response: Response): Promise<VenueAnswer> {
  const body = (await response.json().catch(() => null)) as { code?: unknown; details?: unknown } | null;
  if (response.ok) return { ok: true, data: body };
  return { ok: false, code: typeof body?.code === "string" ? body.code : "transient", details: body?.details };
}

/**
 * The venue's own HTTP routes, called in process as the signed-in caller: the same authentication, role check,
 * validation, idempotency and events as a request from the staff app. The venue id is the one of the chat's path.
 */
export function venueApi(app: Hono<AppEnv>, c: Context<AppEnv>, venueId: string, chatId: string): VenueApi {
  const base = `/v1/venues/${encodeURIComponent(venueId)}`;
  const headers = callerHeaders(c);
  const principal = c.get("principal");
  const send = async (path: string, init: RequestInit): Promise<VenueAnswer> => {
    try {
      return await answerOf(await app.request(new URL(base + path, c.req.url), init, c.env));
    } catch {
      return { ok: false, code: "transient" };
    }
  };
  const write = (method: string, path: string, toolCallId: string, body?: unknown) => {
    // One key per tool call of one conversation of one person, so a repeated approval replays the first outcome.
    const key = createHash("sha256").update(`${principal}\n${chatId}\n${toolCallId}`).digest("hex");
    return send(path, {
      method,
      headers: {
        ...headers,
        "Idempotency-Key": `assistant-${key}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  };
  return {
    get(path, query = {}) {
      const params = new URLSearchParams();
      for (const [name, value] of Object.entries(query)) {
        if (value !== undefined) params.set(name, String(value));
      }
      const search = params.size > 0 ? `?${params}` : "";
      return send(path + search, { headers });
    },
    post: (path, toolCallId, body) => write("POST", path, toolCallId, body),
    put: (path, toolCallId, body) => write("PUT", path, toolCallId, body),
    patch: (path, toolCallId, body) => write("PATCH", path, toolCallId, body),
    delete: (path, toolCallId, body) => write("DELETE", path, toolCallId, body),
  };
}

/** The venue's name and time zone, and the caller's role, as the caller's own venue list has them. */
export async function venueOf(app: Hono<AppEnv>, c: Context<AppEnv>, venueId: string) {
  const response = await app.request(new URL("/v1/venues", c.req.url), { headers: callerHeaders(c) }, c.env);
  if (!response.ok) return null;
  const { venues } = (await response.json()) as { venues: { id: string; name: string; timezone: string; role: string }[] };
  return venues.find((venue) => venue.id === venueId) ?? null;
}
