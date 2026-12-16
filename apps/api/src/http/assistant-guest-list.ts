import { convertToModelMessages, generateText, safeValidateUIMessages, type UIMessage } from "ai";
import type { Context, Hono } from "hono";
import { assistantMessageError, withTextFilesInline } from "../lib/assistant/attachments";
import { withFilesAsText } from "../lib/assistant/extract-text";
import { assistantEnabled, assistantModel } from "../lib/assistant/model";
import { guestListSchema, planTools } from "../lib/assistant/plan-tools";
import { guestListInstructions } from "../lib/assistant/prompt";
import { assistantGuestListSchema } from "./assistant-schemas";
import {
  chosenModel,
  fileOptions,
  logFailure,
  MAX_ANSWER_TOKENS,
  NO_RETENTION_FREE_PROVIDER,
  noRetentionFreeProvider,
  refusedInput,
} from "./assistant-model-call";
import { venueOf } from "./assistant-venue-api";
import { sendError } from "./send-error";
import type { AppEnv } from "./types";

type ListRun = {
  c: Context<AppEnv>;
  timezone: string;
  choice: NonNullable<ReturnType<typeof chosenModel>>;
  messages: UIMessage[];
};

/**
 * One model call with one possible answer. What it read goes back to the staff app, which shows it to the person;
 * nothing is written here.
 */
export async function assistantGuestList(app: Hono<AppEnv>, c: Context<AppEnv>, venueId: string) {
  if (!assistantEnabled()) return sendError(c, "assistant_unavailable");
  const parsed = assistantGuestListSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return sendError(c, "invalid_request");
  const venue = await venueOf(app, c, venueId);
  if (!venue) return sendError(c, "venue_not_found");
  const choice = chosenModel(parsed.data.model);
  if (!choice) return sendError(c, "assistant_model_unavailable");

  const validated = await safeValidateUIMessages<UIMessage>({ messages: [{ id: "list", role: "user", parts: parsed.data.files }] });
  if (!validated.success) return sendError(c, "invalid_request");
  const messages = validated.data;
  if (messages.some((message) => message.parts.some((part) => part.type !== "file"))) return sendError(c, "invalid_request");
  const invalid = assistantMessageError(messages, choice.documents);
  if (invalid) return sendError(c, invalid);
  return readGuestList({ c, timezone: venue.timezone, choice, messages });
}

async function readGuestList({ c, timezone, choice, messages }: ListRun) {
  const tools = { reportGuestList: planTools.reportGuestList };
  try {
    const model = assistantModel(choice.id);
    const reasoning = choice.lowReasoning ? ("low" as const) : undefined;
    // First the words on the photo or the file, then the list is read from them as from typed text (ADR-0034).
    const text = await withFilesAsText(withTextFilesInline(messages), {
      model, providerOptions: fileOptions(messages), reasoning, abortSignal: c.req.raw.signal,
    });
    const { toolCalls } = await generateText({
      model,
      instructions: guestListInstructions({ timezone }),
      messages: await convertToModelMessages(text, { tools }),
      tools,
      toolChoice: { type: "tool", toolName: "reportGuestList" },
      maxOutputTokens: MAX_ANSWER_TOKENS,
      reasoning,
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
}
