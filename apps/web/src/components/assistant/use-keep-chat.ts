import { useEffect, useRef } from "react";
import type { ChatStatus, UIMessage } from "ai";
import { useChatsStore } from "@/stores/assistant-chats-store";
import { keptMessages } from "./kept-messages";

/**
 * Keep the conversation in this browser. While an answer arrives it is written once the answer is whole, so each word
 * is not a write; if the page goes away first, what had arrived is kept.
 */
export function useKeepChat(venueId: string, chatId: string, messages: UIMessage[], status: ChatStatus): void {
  const save = useChatsStore((state) => state.save);
  const latest = useRef(messages);
  latest.current = messages;

  useEffect(() => {
    if (status !== "streaming") save(venueId, chatId, keptMessages(messages));
  }, [venueId, chatId, messages, status, save]);

  useEffect(() => {
    const keep = () => save(venueId, chatId, keptMessages(latest.current));
    const keepWhenHidden = () => document.visibilityState === "hidden" && keep();
    window.addEventListener("pagehide", keep);
    document.addEventListener("visibilitychange", keepWhenHidden);
    return () => {
      window.removeEventListener("pagehide", keep);
      document.removeEventListener("visibilitychange", keepWhenHidden);
    };
  }, [venueId, chatId, save]);
}
