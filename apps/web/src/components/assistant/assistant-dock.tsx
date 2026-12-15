import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DefaultChatTransport, isToolUIPart, lastAssistantMessageIsCompleteWithApprovalResponses, type UIMessage } from "ai";
import { PlugZapIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useVenues } from "@/hooks/use-venues";
import { toast } from "sonner";
import { t as say, useT } from "@/i18n";
import { api, type Reservation, type Venue } from "@/lib/api";
import { assistantChatPath, getAssistantStatus, refreshVenueData } from "@/lib/assistant-api";
import { venueNow } from "@/lib/date";
import { undoWindow } from "@/lib/deferred";
import { errorMessage } from "@/lib/error-message";
import { useAssistantStore } from "@/stores/assistant-store";
import { useUiStore } from "@/stores/ui-store";
import { AssistantPanel } from "./assistant-panel";
import { AssistantThread } from "./assistant-thread";
import { changeKind, changePhase, changesOf, reservationIdOf, type ToolCall } from "./changes";
import { AssistantSessionContext, type AssistantSession } from "./session";

/** How much of a long conversation goes back to the server with each message (it reads at most 60). */
const SENT_MESSAGES = 40;

/** What the model is told about a change the person left undecided and moved on from. Not shown to the person. */
const MOVED_ON = "The person wrote a new message instead of approving this change. It was not applied."; // i18n-ok

/** The API refuses a body over 256 KB. Lookups are the bulk of a long conversation, so the oldest turns go first. */
const SENT_CHARACTERS = 120_000;

/** The messages from the first thing the person said at or after `from`: a conversation is never cut mid-answer. */
function fromTurn(messages: UIMessage[], from: number): UIMessage[] {
  const start = messages.findIndex((message, index) => index >= from && message.role === "user");
  return start > 0 ? messages.slice(start) : messages;
}

/** The most recent part of the conversation, within what the server reads. */
export function recent(messages: UIMessage[]): UIMessage[] {
  let kept = messages.length > SENT_MESSAGES ? fromTurn(messages, messages.length - SENT_MESSAGES) : messages;
  while (JSON.stringify(kept).length > SENT_CHARACTERS) {
    const shorter = fromTurn(kept, 1);
    if (shorter === kept) break;
    kept = shorter;
  }
  return kept;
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

function Conversation({ venue, onNewChat }: { venue: Venue; onNewChat: () => void }) {
  const open = useAssistantStore((state) => state.open);
  const setOpen = useAssistantStore((state) => state.setOpen);
  const queryClient = useQueryClient();
  const venueId = venue.id;

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: assistantChatPath(venueId),
        credentials: "same-origin",
        prepareSendMessagesRequest: ({ id, messages }) => {
          const { locale, timeFormat } = useUiStore.getState();
          return { body: { id, messages: recent(messages), locale, timeFormat } };
        },
      }),
    [venueId],
  );

  const { messages, status, error, sendMessage, setMessages, stop, clearError, addToolApprovalResponse } = useChat({
    transport,
    // Once every change of a step is approved or dismissed, the answers go to the server, which applies the approved ones.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
  });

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
  const holding = useRef(new Map<string, { call: ToolCall; timer: ReturnType<typeof setTimeout> | null }>());

  const letGo = useCallback((callId: string): ToolCall | undefined => {
    const entry = holding.current.get(callId);
    if (!entry) return undefined;
    if (entry.timer) clearTimeout(entry.timer);
    holding.current.delete(callId);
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
          holding.current.set(call.id, { call, timer: ms > 0 ? setTimeout(() => commit(call.id), ms) : null });
          setHeld((ids) => [...ids, call.id]);
          continue;
        }
        void respond.current({ id: call.approvalId, approved });
      }
    },
    [commit],
  );

  // Closing the panel, or the phone putting the browser away, does not lose a cancellation the person applied.
  useEffect(() => {
    if (!open) commitAll();
  }, [open, commitAll]);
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
    (value: string) => {
      setMessages((current) =>
        rewriteCalls(current, (part) =>
          part.state === "approval-requested" || part.state === "approval-responded"
            ? { ...part, state: "output-denied", approval: { ...part.approval, approved: false, reason: MOVED_ON } }
            : null,
        ),
      );
      void sendMessage({ text: value });
    },
    [setMessages, sendMessage],
  );

  // A message written while a cancellation was held waits here: the cancellation the person applied goes first,
  // and the message follows the answer to it.
  const [outbox, setOutbox] = useState<string | null>(null);
  const unsettled = changes.some((call) => ["pending", "queued"].includes(changePhase(call)));
  useEffect(() => {
    if (outbox === null || working || error || unsettled || held.length > 0) return;
    setOutbox(null);
    sendNow(outbox);
  }, [outbox, working, error, unsettled, held, sendNow]);

  const send = (value: string) => {
    clearError();
    if (outbox !== null) {
      setOutbox(`${outbox}\n${value}`);
      return;
    }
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
        <Body venueId={venueId}>
          <AssistantThread
            messages={messages}
            status={status}
            error={error}
            outbox={outbox}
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
function Body({ venueId, children }: { venueId: string; children: React.ReactNode }) {
  const t = useT();
  const status = useQuery({
    queryKey: ["assistant", venueId],
    queryFn: () => getAssistantStatus(venueId),
    staleTime: 60_000,
  });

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
