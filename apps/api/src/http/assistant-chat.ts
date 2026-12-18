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
import type { Context, Hono } from "hono";
import { assistantMessageError, lastTurnHasFile, withTextFilesInline } from "../lib/assistant/attachments";
import { withFilesAsText } from "../lib/assistant/extract-text";
import { refusedAppChange } from "../lib/assistant/app-tools";
import { layoutProposals } from "../lib/assistant/layout-proposals";
import { assistantModel, assistantEnabled } from "../lib/assistant/model";
import { assistantInstructions } from "../lib/assistant/prompt";
import { reservationChanges } from "../lib/assistant/reservation-change-tool";
import { describeScreen } from "../lib/assistant/screen";
import { createToolEnv } from "../lib/assistant/tool-env";
import { assistantToolApproval, assistantTools, offeredTools } from "../lib/assistant/tools";
import { localDateTime } from "../lib/time";
import { assistantChatSchema } from "./assistant-schemas";
import {
  chosenModel,
  fileOptions,
  FILE_REFUSED,
  logFailure,
  MAX_ANSWER_TOKENS,
  MODEL_FAILED,
  NO_RETENTION_FREE_PROVIDER,
  noRetentionFreeProvider,
  refusedInput,
} from "./assistant-model-call";
import { venueApi, venueOf } from "./assistant-venue-api";
import { sendError } from "./send-error";
import type { AppEnv } from "./types";

/** Model calls one request may cost: lookups, the proposed changes, and the answer, which the last call has to give. */
const MAX_STEPS = 12;
/**
 * The same budget across requests. A tool the staff app runs ends the request, and its result starts another with steps
 * of its own, so without this a model that kept calling one would never stop. When it is spent the model has to answer.
 */
const MAX_TURN_STEPS = 24;

type ChatRun = {
  c: Context<AppEnv>;
  venue: NonNullable<Awaited<ReturnType<typeof venueOf>>>;
  choice: NonNullable<ReturnType<typeof chosenModel>>;
  tools: ReturnType<typeof assistantTools>;
  layouts: ReturnType<typeof layoutProposals>;
  changes: ReturnType<typeof reservationChanges>;
  messages: UIMessage[];
  locale: "en" | "es";
  timeFormat: "12h" | "24h";
  screen: string;
};

/** The chat of the in-app assistant: checks the request, then streams the model's answer. */
export async function assistantChat(app: Hono<AppEnv>, c: Context<AppEnv>, venueId: string) {
  if (!assistantEnabled()) return sendError(c, "assistant_unavailable");
  const parsed = assistantChatSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const { locale = "en", timeFormat = "24h" } = parsed.data;

  const venue = await venueOf(app, c, venueId);
  if (!venue) return sendError(c, "venue_not_found");

  // TODO(assistant): `id` is optional, and without it the idempotency key of a write is only person plus tool call id, so two chats
  // that reuse a tool call id replay the first outcome and apply nothing. Require `id` in assistantChatSchema.
  const api = venueApi(app, c, venueId, parsed.data.id ?? "");
  const layouts = layoutProposals({ api, timezone: venue.timezone });
  const today = localDateTime(new Date(), venue.timezone).date;
  const changes = reservationChanges({ api, today, approved: approvedCalls(parsed.data.messages) });
  const tools = assistantTools({ api, today, timezone: venue.timezone, layouts, changes, admin: venue.role === "admin" });
  const validated = await safeValidateUIMessages<UIMessage>({ messages: parsed.data.messages, tools });
  if (!validated.success) return sendError(c, "invalid_request");
  const choice = chosenModel(parsed.data.model);
  if (!choice) return sendError(c, "assistant_model_unavailable");
  const messages = validated.data;
  const invalid = assistantMessageError(messages, choice.documents);
  if (invalid) return sendError(c, invalid);
  const screen = await describeScreen(parsed.data.screen, api, createToolEnv({ api, today }).tableCatalog);
  return streamChat({ c, venue, choice, tools, layouts, changes, messages, locale, timeFormat, screen });
}

async function streamChat(run: ChatRun) {
  const { c, venue, choice, tools, layouts, changes, messages } = run;
  // A photo, a PDF or a spreadsheet is read first, in one call each, and the assistant works on what it says (ADR-0034).
  // TODO(assistant): nothing is written to the response while files are read (one model call each), and the answer below can run 12 steps
  // with no timeout or keepalive, so a request limit at the proxy (two minutes) cuts a long answer. Stream early or send heartbeats.
  const sent = await withFilesAsText(withTextFilesInline(messages), {
    model: assistantModel(choice.id),
    providerOptions: fileOptions(messages),
    abortSignal: c.req.raw.signal,
    timezone: venue.timezone,
  });
  const spent = turnSteps(messages);
  // Once a model call has ended well, the model has taken the conversation, files included.
  let taken = false;

  const result = streamText({
    model: assistantModel(choice.id),
    instructions: assistantInstructions({ venueName: venue.name, timezone: venue.timezone, admin: venue.role === "admin", locale: run.locale, timeFormat: run.timeFormat, screen: run.screen }),
    // A tool call cut short by Stop has no result, and a model rejects a history that holds one.
    messages: await convertToModelMessages(sent, { tools, ignoreIncompleteToolCalls: true }),
    tools,
    activeTools: offeredTools(tools, venue.role),
    // A change of the layouts that cannot be done runs at once, only to tell the model why: it never writes.
    // So does a change of reservations that cannot be made: the model hears why and the ways out, and nobody is asked.
    // A general change to a path it may not send is answered at once too: there is nothing to approve.
    toolApproval: async ({ toolCall }) =>
      (await layouts.refuses(toolCall)) || (await changes.refuses(toolCall)) || refusedAppChange(toolCall) ? "not-applicable" : assistantToolApproval({ toolCall }),
    prepareStep: ({ stepNumber }) => ({ toolChoice: toolChoiceFor(stepNumber, spent) }),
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
      onError: (error) => streamFailure(error, !taken && lastTurnHasFile(sent)),
    }),
  });
}

function toolChoiceFor(stepNumber: number, spent: number): "none" | "auto" {
  return stepNumber >= MAX_STEPS - 1 || spent + stepNumber >= MAX_TURN_STEPS ? "none" : "auto";
}

/** What the chat stream says for a failed model call; `fileMayBeRefused` is whether the last turn's file could be why. */
function streamFailure(error: unknown, fileMayBeRefused: boolean) {
  if (noRetentionFreeProvider(error)) return NO_RETENTION_FREE_PROVIDER;
  return fileMayBeRefused && refusedInput(error) ? FILE_REFUSED : MODEL_FAILED;
}

/** The model calls already spent on the answer that this request continues. */
function turnSteps(messages: UIMessage[]): number {
  const last = messages.at(-1);
  return last?.role === "assistant" ? last.parts.filter((part) => part.type === "step-start").length : 0;
}

/** The tool calls the person approved in the conversation as it was sent. */
function approvedCalls(messages: unknown[]): Set<string> {
  const ids = new Set<string>();
  for (const message of messages) {
    const parts = (message as { parts?: unknown }).parts;
    for (const part of Array.isArray(parts) ? parts : []) {
      const { toolCallId, approval } = part as { toolCallId?: unknown; approval?: { approved?: unknown } };
      if (typeof toolCallId === "string" && approval?.approved === true) ids.add(toolCallId);
    }
  }
  return ids;
}
