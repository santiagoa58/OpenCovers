import { useCallback, useMemo, useRef, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useArrival } from "@/components/ui/use-arrival";
import { useVenues } from "@/hooks/use-venues";
import type { Venue } from "@/lib/api";
import { venueNow } from "@/lib/date";
import { newChatId, useChatsStore } from "@/stores/assistant-chats-store";
import { useAssistantStore } from "@/stores/assistant-store";
import { useUiStore } from "@/stores/ui-store";
import { useAssistantDraft } from "./assistant-draft";
import { AssistantModelPicker } from "./assistant-model-picker";
import { AssistantThread } from "./assistant-thread";
import { ConversationFrame } from "./conversation-frame";
import { AssistantSessionContext, type AssistantSession } from "./session";
import { useAssistantCatalog, useModelChoice } from "./use-assistant-catalog";
import { useAssistantChat, useChatRefs, useLatestChat } from "./use-assistant-chat";
import { useCardMemory } from "./use-card-memory";
import { useKeepChat } from "./use-keep-chat";
import { useHeldChanges } from "./use-held-changes";
import { useSending } from "./use-sending";
import { useTurn } from "./use-turn";
import { useUnreadFiles } from "./use-unread-files";

/**
 * The assistant of the venue in use, for a member who may change reservations. It stays mounted while the panel is
 * closed, so closing the panel keeps the conversation. The conversation is kept in this browser as well: after a
 * reload it is the one that was open, and "New chat" starts another one and leaves the earlier ones in the list.
 */
export function AssistantDock() {
  const venueId = useUiStore((state) => state.venueId);
  const venue = useVenues().data?.venues.find((item) => item.id === venueId);
  // Until the restaurant has a conversation of its own, an empty one with a name of its own.
  const [fresh] = useState(newChatId);
  const kept = useChatsStore((state) => (venueId ? state.open[venueId] : undefined)) ?? fresh;
  if (!venue || venue.role === "read") return null;
  return <Conversation key={`${venue.id}:${kept}`} venue={venue} chatId={kept} />;
}

function Conversation({ venue, chatId }: { venue: Venue; chatId: string }) {
  const open = useAssistantStore((state) => state.open);
  const setOpen = useAssistantStore((state) => state.setOpen);
  const setCollapsed = useAssistantStore((state) => state.setCollapsed);
  const venueId = venue.id;
  const [initial] = useState(() => useChatsStore.getState().chats[chatId]?.messages ?? []);
  const draft = useAssistantDraft();
  const refs = useChatRefs();
  // Where the panel covers the screen, a tool that shows something there puts it away as a bar, and brings it back.
  const chat = useAssistantChat(venueId, { id: chatId, messages: initial }, refs, (show) => (show ? setOpen(true) : setCollapsed(true)));
  const { messages, status, error, setMessages } = chat;
  useKeepChat(venueId, chatId, messages, status);
  const { assistantStatus, catalog, maxAttachmentBytes } = useAssistantCatalog(venueId, open);
  const { models, model, needsDocuments, setSelectedModel } = useModelChoice(catalog, messages, draft.attachments);
  refs.requestSettings.current = { model: model?.id, maxAttachmentBytes };
  const unreadFiles = useUnreadFiles(error, messages, setMessages);
  const { before, remember, ready, reportReady } = useCardMemory();

  const latest = useLatestChat(chat);
  const { held, sentHere, holding, letGo, release, decide } = useHeldChanges(venueId, open, latest, refs);
  const { pending, undecided, working, unsettled, stopAll, markUndone } = useTurn(chat, venueId, refs, held, sentHere);
  const idle = !working && !unsettled && held.length === 0;
  const { send, outbox, retry } = useSending(chat, { idle, pending, holdsAny: () => holding.current.size > 0, letGo, latest });

  const today = venueNow(venue.timezone).date;
  const sendRef = useRef(send);
  sendRef.current = send;
  const ask = useCallback((text: string) => sendRef.current({ text, files: [] }), []);
  const session = useMemo<AssistantSession>(
    () => ({ venueId, role: venue.role, today, before, remember, ready, reportReady, decide, held, sentHere, release, markUndone, ask, retry, working, undecided }),
    [venueId, venue.role, today, before, remember, ready, reportReady, decide, held, sentHere, release, markUndone, ask, retry, working, undecided],
  );

  return (
    <AssistantSessionContext.Provider value={session}>
      <ConversationFrame venueId={venueId} chatId={chatId} status={assistantStatus} working={working} waiting={undecided} started={messages.length > 0}>
        <AssistantThread
          messages={messages}
          status={working && status === "ready" ? "streaming" : status}
          error={error}
          unreadFiles={unreadFiles}
          outbox={outbox}
          draft={draft}
          controls={
            <ModelControls catalog={catalog} models={models} model={model} disabled={!idle || outbox !== null} needsDocuments={needsDocuments} onChange={setSelectedModel} />
          }
          maxBytes={model && !catalog.isError ? maxAttachmentBytes : 0}
          documents={model?.documents ?? false}
          onSend={send}
          onStop={stopAll}
          onRetry={retry}
        />
      </ConversationFrame>
    </AssistantSessionContext.Provider>
  );
}

type ModelChoice = ReturnType<typeof useModelChoice>;

/** The choice of the model, under the conversation: a placeholder while the server is asked which there are. */
function ModelControls({
  catalog,
  models,
  model,
  disabled,
  needsDocuments,
  onChange,
}: Pick<ModelChoice, "models" | "model" | "needsDocuments"> & {
  catalog: ReturnType<typeof useAssistantCatalog>["catalog"];
  disabled: boolean;
  onChange: ModelChoice["setSelectedModel"];
}) {
  // The placeholder stands in the picker's own box, so the conversation under it does not move when it comes.
  const arrival = useArrival(catalog.isPending);
  if (catalog.isPending) {
    return (
      <div className="border-b px-3 py-2">
        <Skeleton className="h-10 sm:h-8" />
      </div>
    );
  }
  return (
    <AssistantModelPicker
      className={arrival}
      models={models}
      model={model}
      disabled={disabled}
      failed={catalog.isError}
      needsDocuments={needsDocuments}
      onChange={onChange}
      onRetry={() => void catalog.refetch()}
    />
  );
}
