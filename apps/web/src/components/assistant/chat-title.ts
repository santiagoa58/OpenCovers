import type { UIMessage } from "ai";
import { elapsed, shortDay } from "@/lib/date";
import { t } from "@/i18n";
import { messageText } from "./thread-text";

/** What the person first asked: it names the conversation in the list. Empty when they sent a file and no words. */
export function firstRequest(messages: UIMessage[]): string {
  const first = messages.find((message) => message.role === "user");
  return first ? messageText(first).trim() : "";
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a conversation was last used, as short as it can be: how long ago for today, the day for before. */
export function lastUsed(updatedAt: number, now = Date.now()): string {
  const age = now - updatedAt;
  if (age < 60_000) return t("assistant.history.justNow");
  return age < DAY_MS ? t("assistant.history.ago", { time: elapsed(new Date(updatedAt).toISOString(), now) }) : shortDay(new Date(updatedAt).toISOString());
}
