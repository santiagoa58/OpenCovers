import type { UIMessage } from "ai";
import { isFileNote } from "./kept-messages";

/** How much of a long conversation goes back to the server with each message (it reads at most 60). */
const SENT_MESSAGES = 40;

/** Give text and tool results a separate history budget from binary attachments. */
const SENT_CHARACTERS = 120_000;

/** The messages from the first thing the person said at or after `from`: a conversation is never cut mid-answer. */
function fromTurn(messages: UIMessage[], from: number): UIMessage[] {
  const start = messages.findIndex((message, index) => index >= from && message.role === "user");
  return start > 0 ? messages.slice(start) : messages;
}

/** The "=" characters that end a base64 text are padding, not data. */
function paddingOf(base64: string): number {
  if (base64.endsWith("==")) return 2;
  return base64.endsWith("=") ? 1 : 0;
}

function overHistoryBudget(messages: UIMessage[], maxAttachmentBytes: number): boolean {
  let attachmentBytes = 0;
  const textHistory = messages.map((message) => ({
    ...message,
    parts: message.parts.filter((part) => {
      if (part.type !== "file") return true;
      const base64 = part.url.slice(part.url.indexOf(",") + 1);
      attachmentBytes += (base64.length * 3) / 4 - paddingOf(base64);
      return false;
    }),
  }));
  return attachmentBytes > maxAttachmentBytes || JSON.stringify(textHistory).length > SENT_CHARACTERS;
}

/** What the model is told of a file that was sent in an earlier visit and is not kept. Not shown to the person. */
const FILE_NOT_KEPT = "A file was attached here. It is no longer available:"; // i18n-ok

/** A note of a file that is not kept goes as words: a message of nothing else would be empty. */
function noteAsText(message: UIMessage): UIMessage {
  if (!message.parts.some(isFileNote)) return message;
  const parts = message.parts.map((part) =>
    isFileNote(part) ? { type: "text" as const, text: `${FILE_NOT_KEPT} ${part.data.name ?? part.data.mediaType} (${part.data.mediaType})` } : part,
  );
  return { ...message, parts };
}

/** The most recent part of the conversation, within what the server reads. */
export function recent(messages: UIMessage[], maxAttachmentBytes = 0): UIMessage[] {
  let kept = messages.length > SENT_MESSAGES ? fromTurn(messages, messages.length - SENT_MESSAGES) : messages;
  while (overHistoryBudget(kept, maxAttachmentBytes)) {
    const shorter = fromTurn(kept, 1);
    if (shorter === kept) break;
    kept = shorter;
  }
  return kept.some((message) => message.parts.some(isFileNote)) ? kept.map(noteAsText) : kept;
}
