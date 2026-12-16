import { ASSISTANT_MODELS, defaultAssistantModel } from "../lib/assistant/catalog";
import { needsDocumentInput, withTextFilesInline } from "../lib/assistant/attachments";
import type { UIMessage } from "ai";

/**
 * Enough to report the longest list (`MAX_LIST_ROWS`), each party with its line as written. A list can be a file or be
 * typed into the chat, so every answer may be this long. A reasoning model also spends part of it thinking.
 */
export const MAX_ANSWER_TOKENS = 32_000;

/**
 * Images and PDFs are file input wherever the offered models run. A spreadsheet or a text document is file input of
 * the models' own provider, which its SDK passes on only when asked to. A conversation that holds one asks for that
 * and puts that provider first among those serving the model.
 *
 * Any file may be a list of guests with their phone numbers, which nothing can take out of a photo. So a request with
 * a file goes only to providers that keep nothing of it, and fails when there is none.
 */
export function fileOptions(messages: UIMessage[]) {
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
export const MODEL_FAILED = "assistant_error";
export const FILE_REFUSED = "assistant_file_refused";
export const NO_RETENTION_FREE_PROVIDER = "assistant_retention_unavailable";

// The conversation is the venue's guests and the staff's words, so a failure is logged by its kind and never whole:
// a provider error carries the request it failed on.
export function logFailure(error: unknown) {
  const name = error instanceof Error ? error.name : typeof error;
  const status = typeof error === "object" && error !== null && "statusCode" in error ? ` (${String(error.statusCode)})` : "";
  console.error(`assistant: the model call failed: ${name}${status}`);
}

/**
 * Whether the gateway found no provider that keeps nothing, or the instance's gateway account may not ask for one. Both
 * come back as a refused request, and only the words tell them from a refused file.
 */
export function noRetentionFreeProvider(error: unknown): boolean {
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
export function refusedInput(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("lastError" in error && error.lastError !== error) return refusedInput(error.lastError);
  const { name, type, statusCode } = error as { name?: unknown; type?: unknown; statusCode?: unknown };
  return (
    name === "AI_UnsupportedFunctionalityError" ||
    type === "invalid_request_error" ||
    (typeof statusCode === "number" && [400, 413, 415, 422].includes(statusCode))
  );
}

/** The model the request names, or the default one when it names none; undefined when it is not on offer. */
export function chosenModel(id: string | undefined) {
  return id ? ASSISTANT_MODELS.find((entry) => entry.id === id) : defaultAssistantModel();
}
