import { createHmac, randomBytes } from "node:crypto";
import type { FileUIPart, UIMessage } from "ai";
import { ASSISTANT_MAX_USER_TEXT } from "../../http/assistant-schemas";

export const MAX_ASSISTANT_ATTACHMENT_BYTES = 8 * 1024 * 1024;
// Base64 adds a third to the byte count. Leave room for text and tool history.
export const MAX_ASSISTANT_BODY = 12 * 1024 * 1024;
/** A text file up to this size is read in full as text. A larger one goes as a file, which the provider reads in part. */
export const MAX_ASSISTANT_INLINE_TEXT_BYTES = 256 * 1024;

const IMAGE_TYPE = /^image\/[a-z0-9!#$&^_.+-]+$/i;
const TEXT_TYPE = /^text\/[a-z0-9!#$&^_.+-]+$/i;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/**
 * The documents a model that reads documents is sent, besides any `text/*` file: the formats the provider of the
 * offered models documents as file input. The server reads none of them. Anything else (an archive, a program,
 * audio, video) is refused here, before a model call that would fail.
 */
const DOCUMENT_TYPES = new Set([
  "application/pdf",
  "application/json",
  "application/rtf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

const isImage = (mediaType: string) => IMAGE_TYPE.test(mediaType);
const isText = (mediaType: string) => TEXT_TYPE.test(mediaType) || mediaType === "application/json";
const isDocument = (mediaType: string) => TEXT_TYPE.test(mediaType) || DOCUMENT_TYPES.has(mediaType.toLowerCase());

/** The base64 of an inline file, or null for anything that is not one. */
function payloadOf(part: FileUIPart): string | null {
  // The SDK can download a URL. The assistant accepts only inline files picked by the user.
  const prefix = `data:${part.mediaType};base64,`;
  if (!part.url.startsWith(prefix)) return null;
  const payload = part.url.slice(prefix.length);
  return payload.length > 0 && payload.length % 4 === 0 && BASE64.test(payload) ? payload : null;
}

/** The bytes a base64 payload ends with as padding. */
function paddingOf(payload: string): number {
  if (payload.endsWith("==")) return 2;
  return payload.endsWith("=") ? 1 : 0;
}

function attachmentSize(part: FileUIPart, documents: boolean): number | null {
  if (part.providerReference || part.providerMetadata) return null;
  if (!isImage(part.mediaType) && !(documents && isDocument(part.mediaType))) return null;
  const payload = payloadOf(part);
  if (payload === null) return null;
  return payload.length * 3 / 4 - paddingOf(payload);
}

type MessageError = "invalid_request" | "assistant_attachment_invalid";

/** What a user message adds to the bytes of files so far, or the error that refuses it. */
function userMessageBytes(message: UIMessage, documents: boolean, bytesBefore: number): number | MessageError {
  let bytes = bytesBefore;
  let text = 0;
  let hasFile = false;
  for (const part of message.parts) {
    if (part.type === "text") {
      text += part.text.length;
      continue;
    }
    if (part.type !== "file") return "invalid_request";
    const size = attachmentSize(part, documents);
    if (size === null || bytes + size > MAX_ASSISTANT_ATTACHMENT_BYTES) return "assistant_attachment_invalid";
    bytes += size;
    hasFile = true;
  }
  if ((!text && !hasFile) || text > ASSISTANT_MAX_USER_TEXT) return "invalid_request";
  return bytes;
}

/** `documents` is whether the chosen model reads documents; every offered model reads images. */
export function assistantMessageError(messages: UIMessage[], documents: boolean): MessageError | undefined {
  let bytes = 0;
  for (const message of messages) {
    if (message.role === "assistant" && message.parts.every((part) => part.type !== "file" && part.type !== "reasoning-file")) continue;
    if (message.role !== "user") return "invalid_request";
    const used = userMessageBytes(message, documents, bytes);
    if (typeof used !== "number") return used;
    bytes = used;
  }
}

/** The words of a small text file, or null when the part is not one or its bytes are not UTF-8 text. */
/** The text of a small text file, or null for any other file. */
export function textOf(part: FileUIPart): string | null {
  if (!isText(part.mediaType)) return null;
  const payload = payloadOf(part);
  if (payload === null) return null;
  const bytes = Buffer.from(payload, "base64");
  if (bytes.length > MAX_ASSISTANT_INLINE_TEXT_BYTES) return null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text.includes("\0") ? null : text;
  } catch {
    // Another encoding (a spreadsheet's export often is): the provider works it out from the file itself.
    return null;
  }
}

// Whoever wrote a file cannot know this, so a file cannot hold the line that ends it and go on as the person's words.
const MARKER_KEY = randomBytes(32);

/**
 * The conversation as the model reads it. A small text file (CSV, plain text, JSON) becomes the text it holds, word
 * for word, because every model reads text; the staff app's copy of the conversation keeps the file. Nothing is
 * parsed, and every other file goes on as the file it is. Call it after `assistantMessageError`.
 *
 * The text sits between two lines that carry the same code. The code is the same each time the conversation comes
 * back, so the provider's cache of the earlier turns still holds.
 */
export function withTextFilesInline(messages: UIMessage[]): UIMessage[] {
  return messages.map((message) => {
    if (message.role !== "user" || message.parts.every((part) => part.type !== "file")) return message;
    const parts = message.parts.map((part, index) => {
      const text = part.type === "file" ? textOf(part) : null;
      if (part.type !== "file" || text === null) return part;
      // The name is what the person's device called the file. It is quoted and cut so it reads as a name.
      const name = JSON.stringify((part.filename ?? "").slice(0, 120));
      const code = createHmac("sha256", MARKER_KEY).update(`${message.id}\n${index}`).digest("hex").slice(0, 12);
      return { type: "text" as const, text: `[Attached file ${name} ${code}]\n${text}\n[End of attached file ${code}]` };
    });
    return { ...message, parts };
  });
}

/**
 * Whether the model is about to be sent a file that is neither an image nor a PDF: a document that needs the
 * provider's wider file input.
 */
export function needsDocumentInput(messages: UIMessage[]): boolean {
  return messages.some((message) =>
    message.parts.some((part) => part.type === "file" && !isImage(part.mediaType) && part.mediaType !== "application/pdf"),
  );
}

/**
 * Whether the turn being answered is the person's own message with a file in it. A file that an answer already
 * followed was read, so a later failure is not about it.
 */
export function lastTurnHasFile(messages: UIMessage[]): boolean {
  const index = messages.map((message) => message.role).lastIndexOf("user");
  if (index < 0 || messages.slice(index + 1).some((message) => message.parts.length > 0)) return false;
  return messages[index]?.parts.some((part) => part.type === "file") ?? false;
}
