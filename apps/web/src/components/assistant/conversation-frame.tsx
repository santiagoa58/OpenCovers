import { type ComponentProps, type ReactNode, useEffect, useMemo, useState } from "react";
import { InlineAlert } from "@/components/inline-alert";
import { useT } from "@/i18n";
import type { SavedChat } from "@/lib/assistant-chat-storage";
import { useChatsStore } from "@/stores/assistant-chats-store";
import { useAssistantStore } from "@/stores/assistant-store";
import { AssistantBody } from "./assistant-body";
import { AssistantPanel } from "./assistant-panel";
import { EarlierChats } from "./earlier-chats";

/** The conversations of a restaurant other than the one open, the most recently used first. */
function useEarlierChats(venueId: string, chatId: string): SavedChat[] {
  const chats = useChatsStore((state) => state.chats);
  return useMemo(
    () => Object.values(chats).filter((chat) => chat.venueId === venueId && chat.id !== chatId).sort((one, other) => other.updatedAt - one.updatedAt),
    [chats, venueId, chatId],
  );
}

/** Said while the browser keeps nothing: what is said here is lost with the page. */
function UnsavedNotice() {
  const t = useT();
  const unsaved = useChatsStore((state) => state.unsaved);
  if (!unsaved) return null;
  return (
    <InlineAlert tone="warning" quiet className="m-3 mb-0">
      {t("assistant.unsaved")}
    </InlineAlert>
  );
}

/**
 * The panel around a conversation: whether it is open or put away, the list of earlier chats the person can switch to
 * instead of the conversation itself, and "New chat".
 */
export function ConversationFrame({
  venueId,
  chatId,
  status,
  working,
  waiting,
  started,
  children,
}: {
  venueId: string;
  chatId: string;
  status: ComponentProps<typeof AssistantBody>["status"];
  working: boolean;
  waiting: number;
  /** Something has been said: there is a chat to start over from. */
  started: boolean;
  children: ReactNode;
}) {
  const open = useAssistantStore((state) => state.open);
  const collapsed = useAssistantStore((state) => state.collapsed);
  const setOpen = useAssistantStore((state) => state.setOpen);
  const setCollapsed = useAssistantStore((state) => state.setCollapsed);
  const setActivity = useAssistantStore((state) => state.setActivity);
  useEffect(() => setActivity(working, waiting), [setActivity, working, waiting]);
  const earlierChats = useEarlierChats(venueId, chatId);
  const [listing, setListing] = useState(false);
  const showList = listing && earlierChats.length > 0;
  // The panel is given `open` rather than left out when closed, so it can slide away instead of vanishing.
  return (
    <AssistantPanel
      open={open}
      collapsed={collapsed}
      onClose={() => setOpen(false)}
      onCollapse={() => setCollapsed(true)}
      onNewChat={started ? () => useChatsStore.getState().start(venueId) : undefined}
      earlier={earlierChats.length > 0 ? { listing: showList, onToggle: () => setListing(!showList) } : undefined}
    >
      <AssistantBody status={status}>
        <UnsavedNotice />
        {showList ? <EarlierChats venueId={venueId} chats={earlierChats} onBack={() => setListing(false)} /> : children}
      </AssistantBody>
    </AssistantPanel>
  );
}
