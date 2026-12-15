import type { FileUIPart, UIMessage } from "ai";
import { ASSISTANT_MAX_USER_TEXT } from "../../http/assistant-schemas";

export const MAX_ASSISTANT_ATTACHMENT_BYTES = 8 * 1024 * 1024;
// Base64 adds a third to the byte count. Leave room for text and tool history.
export const MAX_ASSISTANT_BODY = 12 * 1024 * 1024;

const IMAGE_TYPE = /^image\/[a-z0-9!#$&^_.+-]+$/i;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function attachmentSize(part: FileUIPart, pdf: boolean): number | null {
  if (part.providerReference || part.providerMetadata) return null;
  if (!IMAGE_TYPE.test(part.mediaType) && !(pdf && part.mediaType === "application/pdf")) return null;
  // The SDK can download a URL. The assistant accepts only inline files picked by the user.
  const prefix = `data:${part.mediaType};base64,`;
  if (!part.url.startsWith(prefix)) return null;
  const payload = part.url.slice(prefix.length);
  if (payload.length === 0 || payload.length % 4 !== 0 || !BASE64.test(payload)) return null;
  return payload.length * 3 / 4 - (payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0);
}

export function assistantMessageError(messages: UIMessage[], pdf: boolean): "invalid_request" | "assistant_attachment_invalid" | undefined {
  let bytes = 0;
  for (const message of messages) {
    if (message.role === "assistant" && message.parts.every((part) => part.type !== "file" && part.type !== "reasoning-file")) continue;
    if (message.role !== "user") return "invalid_request";
    let text = 0;
    let hasFile = false;
    for (const part of message.parts) {
      if (part.type === "text") text += part.text.length;
      else if (part.type === "file") {
        const size = attachmentSize(part, pdf);
        if (size === null || bytes + size > MAX_ASSISTANT_ATTACHMENT_BYTES) return "assistant_attachment_invalid";
        bytes += size;
        hasFile = true;
      } else return "invalid_request";
    }
    if ((!text && !hasFile) || text > ASSISTANT_MAX_USER_TEXT) return "invalid_request";
  }
}
