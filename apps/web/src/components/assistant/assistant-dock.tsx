import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { DefaultChatTransport, isToolUIPart, lastAssistantMessageIsCompleteWithApprovalResponses, type UIMessage } from "ai";
import { PlugZapIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useVenues } from "@/hooks/use-venues";
import { toast } from "@/lib/toast";
import { t as say, useT } from "@/i18n";
import { api, type Reservation, type Venue } from "@/lib/api";
import { assistantChatPath, getAssistantCatalog, getAssistantStatus, refreshVenueData } from "@/lib/assistant-api";
import { venueNow } from "@/lib/date";
import { undoWindow } from "@/lib/deferred";
import { errorMessage } from "@/lib/error-message";
import { useAssistantStore } from "@/stores/assistant-store";
import { useUiStore } from "@/stores/ui-store";
import { AssistantPanel } from "./assistant-panel";
import { AssistantModelPicker } from "./assistant-model-picker";
import { useAssistantDraft, type AssistantSubmission } from "./assistant-draft";
import { AssistantThread } from "./assistant-thread";
import { changeKind, changePhase, changesOf, reservationIdOf, type ToolCall } from "./changes";
import { AssistantSessionContext, type AssistantSession } from "./session";

/** How much of a long conversation goes back to the server with each message (it reads at most 60). */
const SENT_MESSAGES = 40;

/** What the model is told about a change the person left undecided and moved on from. Not shown to the person. */
const MOVED_ON = "The person wrote a new message instead of approving this change. It was not applied."; // i18n-ok

/** Give text and tool results a separate history budget from binary attachments. */
const SENT_CHARACTERS = 120_000;

/** The messages from the first thing the person said at or after `from`: a conversation is never cut mid-answer. */
function fromTurn(messages: UIMessage[], from: number): UIMessage[] {
  const start = messages.findIndex((message, index) => index >= from && message.role === "user");
  return start > 0 ? messages.slice(start) : messages;
}

/** The most recent part of the conversation, within what the server reads. */
export function recent(messages: UIMessage[], maxAttachmentBytes = 0): UIMessage[] {
  let kept = messages.length > SENT_MESSAGES ? fromTurn(messages, messages.length - SENT_MESSAGES) : messages;
  while (overHistoryBudget(kept, maxAttachmentBytes)) {
    const shorter = fromTurn(kept, 1);
    if (shorter === kept) break;
    kept = shorter;
  }
  return kept;
}

function overHistoryBudget(messages: UIMessage[], maxAttachmentBytes: number): boolean {
  let attachmentBytes = 0;
  const textHistory = messages.map((message) => ({
    ...message,
    parts: message.parts.filter((part) => {
      if (part.type !== "file") return true;
      const base64 = part.url.slice(part.url.indexOf(",") + 1);
      attachmentBytes += base64.length * 3 / 4 - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
      return false;
    }),
  }));
  return attachmentBytes > maxAttachmentBytes || JSON.stringify(textHistory).length > SENT_CHARACTERS;
}

/** Rewrite the tool calls of a conversation that `change` returns something for. */
function rewriteCalls(messages: UIMessage[], change: (part: Extract<UIMessage["parts"][number], { toolCallId: string }>) => object | null): UIMessage[] {
  return messages.map((message) => {
    let touched = false;
    const parts = message.parts.map((part) => {
      const next = isToolUIPart(part) ? change(part) : null;
      if (!next) return part;
      touched = true;
      return next as typeof part;
    });
    return touched ? { ...message, parts } : message;
  });
}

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

/** The notice that carries Undo for a held cancellation while the panel is closed. */
const holdToast = (callId: string) => `assistant-hold-${callId}`;

function Conversation({ venue, onNewChat }: { venue: Venue; onNewChat: () => void }) {
  const open = useAssistantStore((state) => state.open);
  const setOpen = useAssistantStore((state) => state.setOpen);
  const queryClient = useQueryClient();
  const venueId = venue.id;
  const draft = useAssistantDraft();
  const [selectedModel, setSelectedModel] = useState<string>();
  const assistantStatus = useQuery({
    queryKey: ["assistant", venueId],
    queryFn: () => getAssistantStatus(venueId),
    enabled: open,
    staleTime: 60_000,
  });
  const catalog = useQuery({
    queryKey: ["assistant-models", venueId],
    queryFn: () => getAssistantCatalog(venueId),
    enabled: open && assistantStatus.data?.enabled === true,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
  const maxAttachmentBytes = catalog.data?.maxAttachmentBytes ?? 0;
  const requestSettings = useRef({ model: selectedModel, maxAttachmentBytes });

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: assistantChatPath(venueId),
        credentials: "same-origin",
        prepareSendMessagesRequest: ({ id, messages }) => {
          const { locale, timeFormat } = useUiStore.getState();
          const { model, maxAttachmentBytes } = requestSettings.current;
          return { body: { id, messages: recent(messages, maxAttachmentBytes), locale, timeFormat, model } };
        },
      }),
    [venueId],
  );

  const { messages, status, error, sendMessage, setMessages, stop, clearError, addToolApprovalResponse } = useChat({
    transport,
    // Once every change of a step is approved or dismissed, the answers go to the server, which applies the approved ones.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
  });

  const needsPdf = draft.attachments.some(({ part }) => part.mediaType === "application/pdf") ||
    messages.some((message) => message.parts.some((part) => part.type === "file" && part.mediaType === "application/pdf"));
  const models = catalog.data?.models ?? [];
  const eligible = needsPdf ? models.filter((model) => model.pdf) : models;
  const model = eligible.find((entry) => entry.id === selectedModel) ??
    eligible.find((entry) => entry.id === catalog.data?.defaultModel) ?? eligible[0];
  requestSettings.current = { model: model?.id, maxAttachmentBytes };

  const [before, setBefore] = useState<Record<string, Reservation>>({});
  const remember = useCallback((callId: string, reservation: Reservation) => {
    setBefore((known) => (known[callId] === reservation ? known : { ...known, [callId]: reservation }));
  }, []);

  // The SDK's answer function is a new one on every render; the timers of held cancellations need the current one.
  const respond = useRef(addToolApprovalResponse);
  respond.current = addToolApprovalResponse;

  // An approved cancellation waits here for a few seconds before its approval is sent: Undo in that window costs
  // nothing, because nothing has happened on the server. The same window as a cancel made on the screens.
  const [held, setHeld] = useState<string[]>([]);
  const holding = useRef(new Map<string, { call: ToolCall; timer: ReturnType<typeof setTimeout> | null; until: number | null }>());

  const letGo = useCallback((callId: string): ToolCall | undefined => {
    const entry = holding.current.get(callId);
    if (!entry) return undefined;
    if (entry.timer) clearTimeout(entry.timer);
    holding.current.delete(callId);
    toast.dismiss(holdToast(callId));
    setHeld((ids) => ids.filter((id) => id !== callId));
    return entry.call;
  }, []);

  /** The window closed (or something flushed it): the approval goes to the server, which cancels. */
  const commit = useCallback(
    (callId: string) => {
      const call = letGo(callId);
      if (call?.approvalId) void respond.current({ id: call.approvalId, approved: true });
    },
    [letGo],
  );
  const commitAll = useCallback(() => {
    for (const callId of [...holding.current.keys()]) commit(callId);
  }, [commit]);

  /** Undo on a held cancellation: the card asks for a decision again. */
  const release = useCallback((callId: string) => void letGo(callId), [letGo]);

  const decide = useCallback(
    (calls: ToolCall[], approved: boolean) => {
      for (const call of calls) {
        if (!call.approvalId) continue;
        if (approved && changeKind(call) === "cancel") {
          if (holding.current.has(call.id)) continue;
          const ms = undoWindow();
          // A window of 0 never closes on its own: tests flush it by closing the panel or sending a message.
          holding.current.set(call.id, { call, timer: ms > 0 ? setTimeout(() => commit(call.id), ms) : null, until: ms > 0 ? Date.now() + ms : null });
          setHeld((ids) => [...ids, call.id]);
          continue;
        }
        void respond.current({ id: call.approvalId, approved });
      }
    },
    [commit],
  );

  // Closing the panel neither loses a cancellation the person applied nor cuts its Undo short: the window goes on
  // as the card promised, and Undo moves to a notice on the screen. Opening the panel again brings the card back.
  useEffect(() => {
    for (const [callId, entry] of holding.current) {
      if (open) {
        toast.dismiss(holdToast(callId));
        continue;
      }
      toast.info(say("assistant.status.holding"), {
        id: holdToast(callId),
        description: say("assistant.card.holdNote"),
        duration: entry.until === null ? Number.POSITIVE_INFINITY : Math.max(0, entry.until - Date.now()) + 400,
        action: {
          label: say("assistant.undo"),
          onClick: () => {
            release(callId);
            toast.info(say("assistant.hold.kept"));
          },
        },
      });
    }
  }, [open, release]);
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === "hidden") commitAll();
    };
    // When the conversation itself goes away (the page, a new chat, another venue) there is no chat left to carry
    // the approval, so the cancellation the person applied is sent through the staff API instead.
    const sendDirectly = () => {
      for (const { call, timer } of holding.current.values()) {
        if (timer) clearTimeout(timer);
        const id = reservationIdOf(call);
        if (!id) continue;
        api
          .cancelReservation(venueId, id, { keepalive: true })
          .then(() => toast.success(say("agenda.cancelled")))
          .catch((err) => toast.error(errorMessage(err, say("agenda.cancelFailed"))))
          .finally(() => void refreshVenueData(queryClient, venueId));
      }
      holding.current.clear();
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", sendDirectly);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", sendDirectly);
      sendDirectly();
    };
  }, [commitAll, queryClient, venueId]);

  const markUndone = useCallback(
    (callId: string) => {
      // The assistant reads this on its next turn, so it does not go on believing the change is in place.
      setMessages((current) =>
        rewriteCalls(current, (part) =>
          part.toolCallId === callId && part.state === "output-available" ? { ...part, output: { ...(part.output as object), undone: true } } : null,
        ),
      );
    },
    [setMessages],
  );

  const retry = useCallback(() => {
    clearError();
    void sendMessage();
  }, [clearError, sendMessage]);

  const changes = changesOf(messages);
  const undecided = changes.filter((call) => changePhase(call) === "pending" && !held.includes(call.id)).length;
  const working = status === "submitted" || status === "streaming";

  // Every screen shows the venue again once a change has been applied (or has failed part of the way).
  const settled = changes.filter((call) => ["applied", "failed", "undone"].includes(changePhase(call))).length;
  const seen = useRef(settled);
  useEffect(() => {
    if (settled > seen.current) void refreshVenueData(queryClient, venueId);
    seen.current = settled;
  }, [settled, queryClient, venueId]);

  /** Send what the person wrote. Changes left undecided are dismissed for them, never applied behind a new request. */
  const sendNow = useCallback(
    (value: AssistantSubmission) => {
      setMessages((current) =>
        rewriteCalls(current, (part) =>
          part.state === "approval-requested" || part.state === "approval-responded"
            ? { ...part, state: "output-denied", approval: { ...part.approval, approved: false, reason: MOVED_ON } }
            : null,
        ),
      );
      void sendMessage(value);
    },
    [setMessages, sendMessage],
  );

  // A message written while a cancellation was held waits here: the cancellation the person applied goes first,
  // and the message follows the answer to it.
  const [outbox, setOutbox] = useState<AssistantSubmission | null>(null);
  const unsettled = changes.some((call) => ["pending", "queued"].includes(changePhase(call)));
  useEffect(() => {
    if (outbox === null || working || error || unsettled || held.length > 0) return;
    setOutbox(null);
    sendNow(outbox);
  }, [outbox, working, error, unsettled, held, sendNow]);

  const send = (value: AssistantSubmission) => {
    if (outbox !== null) return;
    clearError();
    if (holding.current.size > 0) {
      setOutbox(value);
      // The rest of that step is dismissed, as a new message always does, so the step can be answered.
      decide(
        changes.filter((call) => changePhase(call) === "pending" && !holding.current.has(call.id)),
        false,
      );
      commitAll();
      return;
    }
    sendNow(value);
  };

  const today = venueNow(venue.timezone).date;
  const session = useMemo<AssistantSession>(
    () => ({ venueId, today, before, remember, decide, held, release, markUndone, retry, working, undecided }),
    [venueId, today, before, remember, decide, held, release, markUndone, retry, working, undecided],
  );

  if (!open) return null;

  return (
    <AssistantSessionContext.Provider value={session}>
      <AssistantPanel onClose={() => setOpen(false)} onNewChat={messages.length > 0 ? onNewChat : undefined}>
        <Body status={assistantStatus}>
          <AssistantThread
            messages={messages}
            status={status}
            error={error}
            outbox={outbox}
            draft={draft}
            controls={catalog.isPending ? <Skeleton className="m-3 h-9" /> : (
              <AssistantModelPicker models={models} model={model} disabled={working || unsettled || held.length > 0 || outbox !== null}
                failed={catalog.isError} needsPdf={needsPdf} onChange={setSelectedModel} onRetry={() => void catalog.refetch()} />
            )}
            maxBytes={model && !catalog.isError ? maxAttachmentBytes : 0}
            pdf={model?.pdf ?? false}
            onSend={send}
            onStop={() => void stop()}
            onRetry={retry}
          />
        </Body>
      </AssistantPanel>
    </AssistantSessionContext.Provider>
  );
}

/** The conversation when the server has the assistant turned on, and what to do about it when it has not. */
function Body({ status, children }: { status: UseQueryResult<{ enabled: boolean }>; children: React.ReactNode }) {
  const t = useT();

  if (status.isPending) {
    return (
      <div className="space-y-3 p-4" aria-busy="true">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
    );
  }
  if (status.isError) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p role="alert" className="text-sm text-muted-foreground">
          {errorMessage(status.error, t("assistant.statusFailed"))}
        </p>
        <Button variant="outline" size="sm" disabled={status.isRefetching} onClick={() => void status.refetch()}>
          {t("common.tryAgain")}
        </Button>
      </div>
    );
  }
  if (!status.data.enabled) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <PlugZapIcon className="size-6" />
        </span>
        <p className="font-medium">{t("assistant.notSetUp.title")}</p>
        <p className="max-w-xs text-sm text-muted-foreground">
          {t("assistant.notSetUp.description", { variable: "AI_GATEWAY_API_KEY" /* i18n-ok */ })}
        </p>
      </div>
    );
  }
  return <>{children}</>;
}
