import { type FileUIPart, NoObjectGeneratedError, safeValidateUIMessages, type UIMessage } from "ai";
import type { Context, Hono } from "hono";
import { assistantMessageError } from "../lib/assistant/attachments";
import { readOnce } from "../lib/assistant/extract-text";
import { assistantEnabled, assistantModel } from "../lib/assistant/model";
import { type GuestList, MAX_LIST_ROWS } from "../lib/assistant/plan-tools";
import { assistantGuestListSchema } from "./assistant-schemas";
import {
  chosenModel,
  fileOptions,
  logFailure,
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
 * One model call per file, whose answer is the list. What it read goes back to the staff app, which shows it to the person;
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
  try {
    const call = { model: assistantModel(choice.id), providerOptions: fileOptions(messages), abortSignal: c.req.raw.signal, timezone };
    // One call per file, which the chat may already have made for the same file (ADR-0034).
    const files = (messages[0]?.parts ?? []).filter((part): part is FileUIPart => part.type === "file");
    const lists = [];
    for (const file of files) lists.push(await readOnce(file, call));
    const list = mergedLists(lists);
    return list.rows.length > 0 ? c.json(list) : sendError(c, "assistant_list_unreadable");
  } catch (error) {
    // An answer that is not in the shape of a list is a list that was not read.
    if (NoObjectGeneratedError.isInstance(error)) return sendError(c, "assistant_list_unreadable");
    logFailure(error);
    if (noRetentionFreeProvider(error)) return sendError(c, NO_RETENTION_FREE_PROVIDER);
    return sendError(c, refusedInput(error) ? "assistant_list_unreadable" : "transient");
  }
}

/** Several files are one list: their parties one after the other, the first day any of them states. */
function mergedLists(lists: GuestList[]): GuestList {
  return {
    rows: lists.flatMap((list) => list.rows).slice(0, MAX_LIST_ROWS),
    ...(lists.find((list) => list.date)?.date ? { date: lists.find((list) => list.date)?.date } : {}),
    ...(lists.find((list) => list.stayMinutes)?.stayMinutes ? { stayMinutes: lists.find((list) => list.stayMinutes)?.stayMinutes } : {}),
    skipped: lists.flatMap((list) => list.skipped ?? []),
  };
}
