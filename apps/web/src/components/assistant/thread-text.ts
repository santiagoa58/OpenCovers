import type { UIMessage } from "ai";

/** Everything a message says in words. */
export function messageText(message: UIMessage): string {
  return message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");
}
