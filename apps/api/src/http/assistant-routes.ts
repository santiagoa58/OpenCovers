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
import {
  assistantMessageError,
  needsDocumentInput,
  lastTurnHasFile,
  MAX_ASSISTANT_ATTACHMENT_BYTES,
  MAX_ASSISTANT_BODY,
  withTextFilesInline,
} from "../lib/assistant/attachments";
import { ASSISTANT_MODELS, defaultAssistantModel } from "../lib/assistant/catalog";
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
 * Images and PDFs are file input wherever the offered models run. A spreadsheet or a text document is file input of
 * the models' own provider, which its SDK passes on only when asked to. A conversation that holds one asks for that
 * and puts that provider first among those serving the model.
 */
const DOCUMENT_INPUT = { openai: { passThroughUnsupportedFiles: true }, gateway: { order: ["openai"] } };

/**
 * What the chat stream says when the model call fails. The staff app has words for both. A refused file is told
 * apart so the person hears which file it was and what to send instead.
 */
const MODEL_FAILED = "assistant_error";
const FILE_REFUSED = "assistant_file_refused";

/**
 * The in-app assistant (ADR-0027). It registers under the venue auth middleware, so a caller is a member of the
 * venue and the chat, a POST, is refused to the `read` role. Session only: an API key has the MCP server.
 */
export function registerAssistantRoutes(
  app: Hono<AppEnv>,
  staffSessionOnly: MiddlewareHandler<AppEnv>,
  /** The chat's budget per person and per venue (ADR-0031). It answers 429 `rate_limited` before the body is read. */
  chatLimit: MiddlewareHandler<AppEnv>,
) {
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

  const limit = bodyLimit({ maxSize: MAX_ASSISTANT_BODY, onError: (c) => sendError(c, "assistant_attachment_invalid") });
  app.post("/v1/venues/:venueId/assistant/chat", staffSessionOnly, chatLimit, limit, async (c) => {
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
    const selected = parsed.data.model;
    const choice = selected ? ASSISTANT_MODELS.find((entry) => entry.id === selected) : defaultAssistantModel();
    if (!choice) return sendError(c, "assistant_model_unavailable");
    const messages = validated.data;
    const invalid = assistantMessageError(messages, choice.documents);
    if (invalid) return sendError(c, invalid);
    const sent = withTextFilesInline(messages);
    // Once a model call has ended well, the model has taken the conversation, files included.
    let taken = false;

    const result = streamText({
      model: assistantModel(choice.id),
      instructions: assistantInstructions({ venueName: venue.name, timezone: venue.timezone, locale, timeFormat }),
      // A tool call cut short by Stop has no result, and a model rejects a history that holds one.
      messages: await convertToModelMessages(sent, { tools, ignoreIncompleteToolCalls: true }),
      tools,
      toolApproval: assistantToolApproval,
      stopWhen: isStepCount(MAX_STEPS),
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      // Staff are mid-service: a short think is enough to look a party up and propose one change.
      reasoning: choice.lowReasoning ? "low" : undefined,
      providerOptions: needsDocumentInput(sent) ? DOCUMENT_INPUT : undefined,
      maxRetries: 1,
      abortSignal: c.req.raw.signal,
      onStepEnd: ({ finishReason }) => {
        if (finishReason !== "error") taken = true;
      },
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
        onError: (error) => (!taken && lastTurnHasFile(sent) && refusedInput(error) ? FILE_REFUSED : MODEL_FAILED),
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

/**
 * Whether a failed model call reads as the provider turning down what it was sent, not as being down, busy or out of
 * credit: the gateway's invalid-request error, an input the provider's SDK does not take, or a status that says the
 * same. Retries that ran out carry the failure they ended on.
 */
function refusedInput(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("lastError" in error && error.lastError !== error) return refusedInput(error.lastError);
  const { name, type, statusCode } = error as { name?: unknown; type?: unknown; statusCode?: unknown };
  return (
    name === "AI_UnsupportedFunctionalityError" ||
    type === "invalid_request_error" ||
    (typeof statusCode === "number" && [400, 413, 415, 422].includes(statusCode))
  );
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
