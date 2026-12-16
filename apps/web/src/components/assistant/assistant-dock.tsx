import { useMemo, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useArrival } from "@/components/ui/use-arrival";
import { useVenues } from "@/hooks/use-venues";
import type { Venue } from "@/lib/api";
import { venueNow } from "@/lib/date";
import { useAssistantStore } from "@/stores/assistant-store";
import { useUiStore } from "@/stores/ui-store";
import { AssistantBody } from "./assistant-body";
import { useAssistantDraft } from "./assistant-draft";
import { AssistantModelPicker } from "./assistant-model-picker";
import { AssistantPanel } from "./assistant-panel";
import { AssistantThread } from "./assistant-thread";
import { AssistantSessionContext, type AssistantSession } from "./session";
import { useAssistantCatalog, useModelChoice } from "./use-assistant-catalog";
import { useAssistantChat, useChatRefs, useLatestChat } from "./use-assistant-chat";
import { useCardMemory } from "./use-card-memory";
import { useHeldChanges } from "./use-held-changes";
import { useSending } from "./use-sending";
import { useTurn } from "./use-turn";
import { useUnreadFiles } from "./use-unread-files";

/**
 * The assistant of the venue in use, for a member who may change reservations. It stays mounted while the panel is
 * closed, so closing the panel keeps the conversation; another venue, or "New chat", starts an empty one. The
 * conversation lives in memory only.
 */
export function AssistantDock() {
  const venueId = useUiStore((state) => state.venueId);
  const venue = useVenues().data?.venues.find((item) => item.id === venueId);
  const [chat, setChat] = useState(0);
  if (!venue || venue.role === "read") return null;
  return <Conversation key={`${venue.id}:${chat}`} venue={venue} onNewChat={() => setChat((number) => number + 1)} />;
}

function Conversation({ venue, onNewChat }: { venue: Venue; onNewChat: () => void }) {
  const open = useAssistantStore((state) => state.open);
  const setOpen = useAssistantStore((state) => state.setOpen);
  const venueId = venue.id;
  const draft = useAssistantDraft();
  const refs = useChatRefs();
  const chat = useAssistantChat(venueId, refs, () => setOpen(false));
  const { messages, status, error, setMessages } = chat;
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
  const session = useMemo<AssistantSession>(
    () => ({ venueId, role: venue.role, today, before, remember, ready, reportReady, decide, held, sentHere, release, markUndone, retry, working, undecided }),
    [venueId, venue.role, today, before, remember, ready, reportReady, decide, held, sentHere, release, markUndone, retry, working, undecided],
  );

  // The panel is given `open` rather than left out when closed, so it can slide away instead of vanishing.
  return (
    <AssistantSessionContext.Provider value={session}>
      <AssistantPanel open={open} onClose={() => setOpen(false)} onNewChat={messages.length > 0 ? onNewChat : undefined}>
        <AssistantBody status={assistantStatus}>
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
        </AssistantBody>
      </AssistantPanel>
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
