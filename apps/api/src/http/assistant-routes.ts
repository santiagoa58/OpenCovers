import { createHash } from "node:crypto";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  generateId,
  isStepCount,
  safeValidateUIMessages,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { assistantMessageError, MAX_ASSISTANT_ATTACHMENT_BYTES, MAX_ASSISTANT_BODY } from "../lib/assistant/attachments";
import { assistantCatalog, defaultAssistantModel } from "../lib/assistant/catalog";
import { assistantEnabled, assistantModel } from "../lib/assistant/model";
import { assistantInstructions } from "../lib/assistant/prompt";
import { assistantToolApproval, assistantTools, type VenueAnswer, type VenueApi } from "../lib/assistant/tools";
import { localDateTime } from "../lib/time";
import { assistantChatSchema } from "./assistant-schemas";
import { sendError } from "./send-error";
import type { AppEnv } from "./types";

/** Model calls one message of the person may cost: lookups, the proposed changes, and the answer. */
const MAX_STEPS = 8;
// A reasoning model spends part of this thinking before it writes, so it is well above what an answer needs.
const MAX_OUTPUT_TOKENS = 4000;

/**
 * The in-app assistant (ADR-0027). It registers under the venue auth middleware, so a caller is a member of the
 * venue and the chat, a POST, is refused to the `read` role. Session only: an API key has the MCP server.
 */
export function registerAssistantRoutes(app: Hono<AppEnv>, staffSessionOnly: MiddlewareHandler<AppEnv>) {
  app.get("/v1/venues/:venueId/assistant", staffSessionOnly, (c) => c.json({ enabled: assistantEnabled() }));
  app.get("/v1/venues/:venueId/assistant/models", staffSessionOnly, async (c) => {
    if (!assistantEnabled()) return sendError(c, "assistant_unavailable");
    const models = await assistantCatalog().catch(() => null);
    if (!models) return sendError(c, "transient");
    c.header("Cache-Control", "no-store");
    return c.json({
      models: models.map(({ id, name, input, output, pdf }) => ({ id, name, input, output, pdf })),
      defaultModel: defaultAssistantModel(models)?.id ?? null,
      maxAttachmentBytes: MAX_ASSISTANT_ATTACHMENT_BYTES,
    });
  });

  const limit = bodyLimit({ maxSize: MAX_ASSISTANT_BODY, onError: (c) => sendError(c, "assistant_attachment_invalid") });
  app.post("/v1/venues/:venueId/assistant/chat", staffSessionOnly, limit, async (c) => {
    if (!assistantEnabled()) return sendError(c, "assistant_unavailable");
    const parsed = assistantChatSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return sendError(c, "invalid_request");
    const { locale = "en", timeFormat = "24h" } = parsed.data;

    const venueId = c.req.param("venueId");
    const venue = await venueOf(app, c, venueId);
    if (!venue) return sendError(c, "venue_not_found");

    const api = venueApi(app, c, venueId, parsed.data.id ?? "");
    const tools = assistantTools({ api, today: localDateTime(new Date(), venue.timezone).date });
    const validated = await safeValidateUIMessages<UIMessage>({ messages: parsed.data.messages, tools });
    if (!validated.success) return sendError(c, "invalid_request");
    const models = await assistantCatalog().catch(() => null);
    if (!models) return sendError(c, "transient");
    const selected = parsed.data.model;
    const choice = selected ? models.find((entry) => entry.id === selected) : defaultAssistantModel(models);
    if (!choice) return sendError(c, "assistant_model_unavailable");
    const messages = validated.data;
    const invalid = assistantMessageError(messages, choice.pdf);
    if (invalid) return sendError(c, invalid);

    const result = streamText({
      model: assistantModel(choice.id),
      instructions: assistantInstructions({ venueName: venue.name, timezone: venue.timezone, locale, timeFormat }),
      // A tool call cut short by Stop has no result, and a model rejects a history that holds one.
      messages: await convertToModelMessages(messages, { tools, ignoreIncompleteToolCalls: true }),
      tools,
      toolApproval: assistantToolApproval,
      stopWhen: isStepCount(MAX_STEPS),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      // Staff are mid-service: a short think is enough to look a party up and propose one change.
      reasoning: choice.lowReasoning ? "low" : undefined,
      maxRetries: 1,
      abortSignal: c.req.raw.signal,
      onError: ({ error }) => logFailure(error),
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        // With the conversation at hand, the answer to an approval continues the assistant message that asked for it.
        originalMessages: messages,
        generateMessageId: generateId,
        sendReasoning: false,
        // The model reads a failed tool call's own text on the next turn, so the client keeps that text as it is.
        redactToolErrors: false,
        onError: () => "assistant_error",
      }),
    });
  });
}

// The conversation is the venue's guests and the staff's words, so a failure is logged by its kind and never whole:
// a provider error carries the request it failed on.
function logFailure(error: unknown) {
  const name = error instanceof Error ? error.name : typeof error;
  const status = typeof error === "object" && error !== null && "statusCode" in error ? ` (${String(error.statusCode)})` : "";
  console.error(`assistant: the model call failed: ${name}${status}`);
}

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
  const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
  if (response.ok) return { ok: true, data: body };
  return { ok: false, code: typeof body?.code === "string" ? body.code : "transient" };
}

/**
 * The venue's own HTTP routes, called in process as the signed-in caller: the same authentication, role check,
 * validation, idempotency and events as a request from the staff app. The venue id is the one of the chat's path.
 */
function venueApi(app: Hono<AppEnv>, c: Context<AppEnv>, venueId: string, chatId: string): VenueApi {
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
  return {
    get(path, query = {}) {
      const params = new URLSearchParams();
      for (const [name, value] of Object.entries(query)) {
        if (value !== undefined) params.set(name, String(value));
      }
      const search = params.size > 0 ? `?${params}` : "";
      return send(path + search, { headers });
    },
    post(path, toolCallId, body) {
      // One key per tool call of one conversation of one person, so a repeated approval replays the first outcome.
      const key = createHash("sha256").update(`${principal}\n${chatId}\n${toolCallId}`).digest("hex");
      return send(path, {
        method: "POST",
        headers: {
          ...headers,
          "Idempotency-Key": `assistant-${key}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    },
  };
}

/** The venue's name and time zone as the caller's own venue list has them. */
async function venueOf(app: Hono<AppEnv>, c: Context<AppEnv>, venueId: string) {
  const response = await app.request(new URL("/v1/venues", c.req.url), { headers: callerHeaders(c) }, c.env);
  if (!response.ok) return null;
  const { venues } = (await response.json()) as { venues: { id: string; name: string; timezone: string }[] };
  return venues.find((venue) => venue.id === venueId) ?? null;
}
