import { createHash } from "node:crypto";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  generateId,
  generateText,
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
import { layoutProposals } from "../lib/assistant/layout-tools";
import { guestListSchema, planTools } from "../lib/assistant/plan-tools";
import { assistantInstructions, guestListInstructions } from "../lib/assistant/prompt";
import { assistantToolApproval, assistantTools, offeredTools, type VenueAnswer, type VenueApi } from "../lib/assistant/tools";
import { localDateTime } from "../lib/time";
import { assistantChatSchema, assistantGuestListSchema, assistantLayoutPreviewSchema } from "./assistant-schemas";
import { sendError } from "./send-error";
import type { AppEnv } from "./types";

/** Model calls one request may cost: lookups, the proposed changes, and the answer, which the last call has to give. */
const MAX_STEPS = 12;
/**
 * The same budget across requests. A tool the staff app runs ends the request, and its result starts another with steps
 * of its own, so without this a model that kept calling one would never stop. When it is spent the model has to answer.
 */
const MAX_TURN_STEPS = 24;
/**
 * Enough to report the longest list (`MAX_LIST_ROWS`), each party with its line as written. A list can be a file or be
 * typed into the chat, so every answer may be this long. A reasoning model also spends part of it thinking.
 */
const MAX_ANSWER_TOKENS = 32_000;

/**
 * Images and PDFs are file input wherever the offered models run. A spreadsheet or a text document is file input of
 * the models' own provider, which its SDK passes on only when asked to. A conversation that holds one asks for that
 * and puts that provider first among those serving the model.
 *
 * Any file may be a list of guests with their phone numbers, which nothing can take out of a photo. So a request with
 * a file goes only to providers that keep nothing of it, and fails when there is none.
 */
function fileOptions(messages: UIMessage[]) {
  if (!messages.some((message) => message.parts.some((part) => part.type === "file"))) return undefined;
  const documents = needsDocumentInput(withTextFilesInline(messages));
  return {
    ...(documents ? { openai: { passThroughUnsupportedFiles: true } } : {}),
    gateway: { zeroDataRetention: true, ...(documents ? { order: ["openai"] } : {}) },
  };
}

/**
 * What the chat stream says when the model call fails. The staff app has words for both. A refused file is told
 * apart so the person hears which file it was and what to send instead.
 */
const MODEL_FAILED = "assistant_error";
const FILE_REFUSED = "assistant_file_refused";
const NO_RETENTION_FREE_PROVIDER = "assistant_retention_unavailable";

/**
 * The in-app assistant (ADR-0027). It registers under the venue auth middleware, so a caller is a member of the
 * venue and the chat, a POST, is refused to the `read` role. Session only: an API key has the MCP server.
 */
export function registerAssistantRoutes(app: Hono<AppEnv>, staffSessionOnly: MiddlewareHandler<AppEnv>) {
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
  app.post("/v1/venues/:venueId/assistant/chat", staffSessionOnly, limit, async (c) => {
    if (!assistantEnabled()) return sendError(c, "assistant_unavailable");
    const parsed = assistantChatSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return sendError(c, "invalid_request");
    const { locale = "en", timeFormat = "24h" } = parsed.data;

    const venueId = c.req.param("venueId");
    const venue = await venueOf(app, c, venueId);
    if (!venue) return sendError(c, "venue_not_found");

    const api = venueApi(app, c, venueId, parsed.data.id ?? "");
    const layouts = layoutProposals({ api, timezone: venue.timezone });
    const tools = assistantTools({ api, today: localDateTime(new Date(), venue.timezone).date, layouts });
    const validated = await safeValidateUIMessages<UIMessage>({ messages: parsed.data.messages, tools });
    if (!validated.success) return sendError(c, "invalid_request");
    const selected = parsed.data.model;
    const choice = selected ? ASSISTANT_MODELS.find((entry) => entry.id === selected) : defaultAssistantModel();
    if (!choice) return sendError(c, "assistant_model_unavailable");
    const messages = validated.data;
    const invalid = assistantMessageError(messages, choice.documents);
    if (invalid) return sendError(c, invalid);
    const sent = withTextFilesInline(messages);
    const spent = turnSteps(messages);
    // Once a model call has ended well, the model has taken the conversation, files included.
    let taken = false;

    const result = streamText({
      model: assistantModel(choice.id),
      instructions: assistantInstructions({ venueName: venue.name, timezone: venue.timezone, admin: venue.role === "admin", locale, timeFormat }),
      // A tool call cut short by Stop has no result, and a model rejects a history that holds one.
      messages: await convertToModelMessages(sent, { tools, ignoreIncompleteToolCalls: true }),
      tools,
      activeTools: offeredTools(tools, venue.role),
      // A change of the layouts that cannot be done runs at once, only to tell the model why: it never writes.
      toolApproval: async ({ toolCall }) => ((await layouts.refuses(toolCall)) ? "not-applicable" : assistantToolApproval({ toolCall })),
      prepareStep: ({ stepNumber }) => ({
        toolChoice: stepNumber >= MAX_STEPS - 1 || spent + stepNumber >= MAX_TURN_STEPS ? "none" : "auto",
      }),
      stopWhen: isStepCount(MAX_STEPS),
      maxOutputTokens: MAX_ANSWER_TOKENS,
      // Staff are mid-service: a short think is enough to look a party up and propose one change.
      reasoning: choice.lowReasoning ? "low" : undefined,
      providerOptions: fileOptions(messages),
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
        onError: (error) => {
          if (noRetentionFreeProvider(error)) return NO_RETENTION_FREE_PROVIDER;
          return !taken && lastTurnHasFile(sent) && refusedInput(error) ? FILE_REFUSED : MODEL_FAILED;
        },
      }),
    });
  });

  // What a proposed change of the floor layouts would do as things are now, for its card (ADR-0032). Writes nothing and
  // asks no model: it is the same dry run that let the proposal become a card.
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

  // One model call with one possible answer. What it read goes back to the staff app, which shows it to the person;
  // nothing is written here.
  app.post("/v1/venues/:venueId/assistant/guest-list", staffSessionOnly, limit, async (c) => {
    if (!assistantEnabled()) return sendError(c, "assistant_unavailable");
    const parsed = assistantGuestListSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return sendError(c, "invalid_request");
    const venue = await venueOf(app, c, c.req.param("venueId"));
    if (!venue) return sendError(c, "venue_not_found");
    const choice = parsed.data.model ? ASSISTANT_MODELS.find((entry) => entry.id === parsed.data.model) : defaultAssistantModel();
    if (!choice) return sendError(c, "assistant_model_unavailable");

    const validated = await safeValidateUIMessages<UIMessage>({ messages: [{ id: "list", role: "user", parts: parsed.data.files }] });
    if (!validated.success) return sendError(c, "invalid_request");
    const messages = validated.data;
    if (messages.some((message) => message.parts.some((part) => part.type !== "file"))) return sendError(c, "invalid_request");
    const invalid = assistantMessageError(messages, choice.documents);
    if (invalid) return sendError(c, invalid);

    const tools = { reportGuestList: planTools.reportGuestList };
    try {
      const { toolCalls } = await generateText({
        model: assistantModel(choice.id),
        instructions: guestListInstructions({ timezone: venue.timezone }),
        messages: await convertToModelMessages(withTextFilesInline(messages), { tools }),
        tools,
        toolChoice: { type: "tool", toolName: "reportGuestList" },
        maxOutputTokens: MAX_ANSWER_TOKENS,
        reasoning: choice.lowReasoning ? "low" : undefined,
        providerOptions: fileOptions(messages),
        maxRetries: 1,
        abortSignal: c.req.raw.signal,
      });
      // An answer that is not this call, or not in its shape, is a list that was not read.
      const list = guestListSchema.safeParse(toolCalls.find((call) => call.toolName === "reportGuestList")?.input);
      return list.success && list.data.rows.length > 0 ? c.json(list.data) : sendError(c, "assistant_list_unreadable");
    } catch (error) {
      logFailure(error);
      if (noRetentionFreeProvider(error)) return sendError(c, NO_RETENTION_FREE_PROVIDER);
      return sendError(c, refusedInput(error) ? "assistant_list_unreadable" : "transient");
    }
  });
}

/** The model calls already spent on the answer that this request continues. */
function turnSteps(messages: UIMessage[]): number {
  const last = messages.at(-1);
  return last?.role === "assistant" ? last.parts.filter((part) => part.type === "step-start").length : 0;
}

// The conversation is the venue's guests and the staff's words, so a failure is logged by its kind and never whole:
// a provider error carries the request it failed on.
function logFailure(error: unknown) {
  const name = error instanceof Error ? error.name : typeof error;
  const status = typeof error === "object" && error !== null && "statusCode" in error ? ` (${String(error.statusCode)})` : "";
  console.error(`assistant: the model call failed: ${name}${status}`);
}

/**
 * Whether the gateway found no provider that keeps nothing, or the instance's gateway account may not ask for one. Both
 * come back as a refused request, and only the words tell them from a refused file.
 */
function noRetentionFreeProvider(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("lastError" in error && error.lastError !== error) return noRetentionFreeProvider(error.lastError);
  const { type, message } = error as { type?: unknown; message?: unknown };
  return type === "no_zdr_providers_available" || (typeof message === "string" && /zero data retention/i.test(message));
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
  const body = (await response.json().catch(() => null)) as { code?: unknown; details?: unknown } | null;
  if (response.ok) return { ok: true, data: body };
  return { ok: false, code: typeof body?.code === "string" ? body.code : "transient", details: body?.details };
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
async function venueOf(app: Hono<AppEnv>, c: Context<AppEnv>, venueId: string) {
  const response = await app.request(new URL("/v1/venues", c.req.url), { headers: callerHeaders(c) }, c.env);
  if (!response.ok) return null;
  const { venues } = (await response.json()) as { venues: { id: string; name: string; timezone: string; role: string }[] };
  return venues.find((venue) => venue.id === venueId) ?? null;
}
