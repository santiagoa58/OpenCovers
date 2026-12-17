import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { DefaultChatTransport, getToolName, isToolUIPart, lastAssistantMessageIsCompleteWithApprovalResponses, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from "ai";
import { PlugZapIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useVenues } from "@/hooks/use-venues";
import { toast } from "@/lib/toast";
import { t as say, useT } from "@/i18n";
import type { Reservation, Venue } from "@/lib/api";
import {
  assistantChatPath,
  ATTACHMENT_REFUSED,
  chatErrorCode,
  FILE_KEPT,
  FILE_UNREADABLE,
  getAssistantCatalog,
  getAssistantStatus,
  refreshVenueData,
} from "@/lib/assistant-api";
import { isDocumentType } from "@/lib/assistant-files";
import { venueNow } from "@/lib/date";
import { undoWindow } from "@/lib/deferred";
import { errorMessage } from "@/lib/error-message";
import { onBeforeSignOut } from "@/lib/forget";
import { useNavigation } from "@/components/layout/navigation";
import { useAssistantStore } from "@/stores/assistant-store";
import { useUiStore } from "@/stores/ui-store";
import { AssistantPanel, useBeside } from "./assistant-panel";
import { AssistantModelPicker } from "./assistant-model-picker";
import { useAssistantDraft, type AssistantSubmission } from "./assistant-draft";
import { AssistantThread } from "./assistant-thread";
import { isAppTool, runAppTool, showsScreen } from "./app-tools";
import { changeKind, changePhase, changesOf, isFinal, OUTCOME_UNKNOWN, sendFinalChange, toToolCall, type ToolCall } from "./changes";
import { heldWords, sentWords } from "./held";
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

/** The last thing the person said, when it carries a file and nothing has been answered since. */
function unansweredTurn(messages: UIMessage[]): { message: UIMessage; index: number } | undefined {
  const index = messages.map((message) => message.role).lastIndexOf("user");
  const message = messages[index];
  if (!message?.parts.some((part) => part.type === "file")) return undefined;
  return messages.slice(index + 1).some((later) => later.parts.length > 0) ? undefined : { message, index };
}

const fileNames = (message: UIMessage | undefined): string[] =>
  (message?.parts ?? []).flatMap((part) => (part.type === "file" ? [part.filename ?? ""] : []));

/** What the model is told of a call that was running here when the person pressed Stop. Not shown to the person. */
const STOPPED = "The person stopped this before it was done."; // i18n-ok

/** The calls that run here and have no result yet. */
const runningHere = (messages: UIMessage[]): string[] =>
  (messages.at(-1)?.role === "assistant" ? (messages.at(-1)?.parts ?? []) : [])
    .map(toToolCall)
    .flatMap((call) => (call && isAppTool(call.name) && call.state === "input-available" ? [call.id] : []));

/** The last step asked for something that was done here, and everything it asked for has its result. */
function answeredHere(messages: UIMessage[], toTell: ReadonlySet<string>): boolean {
  if (!lastAssistantMessageIsCompleteWithToolCalls({ messages })) return false;
  const parts = messages.at(-1)?.parts ?? [];
  return parts.slice(parts.map((part) => part.type).lastIndexOf("step-start") + 1).some((part) => isToolUIPart(part) && (isAppTool(getToolName(part)) || toTell.has(part.toolCallId)));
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

/** The notice that carries Undo for a held change while the panel is closed. */
const holdToast = (callId: string) => `assistant-hold-${callId}`;

function Conversation({ venue, onNewChat }: { venue: Venue; onNewChat: () => void }) {
  const open = useAssistantStore((state) => state.open);
  const setOpen = useAssistantStore((state) => state.setOpen);
  const queryClient = useQueryClient();
  const venueId = venue.id;
  const draft = useAssistantDraft();
  const beside = useBeside();
  const besideRef = useRef(beside);
  besideRef.current = beside;
  const navigation = useRef(useNavigation());
  navigation.current = useNavigation();
  // A tool that runs here may still be reading when its conversation goes away or the person presses Stop. It then
  // changes nothing and answers nothing.
  const gone = useRef(false);
  const stopped = useRef(new Set<string>());
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const selectedModel = useAssistantStore((state) => state.model);
  const setSelectedModel = useAssistantStore((state) => state.setModel);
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

  // The held changes that were sent through the staff API, and those of them whose answer the model has not been sent.
  const [sentHere, setSentHere] = useState<string[]>([]);
  const toTell = useRef(new Set<string>());

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: assistantChatPath(venueId),
        credentials: "same-origin",
        prepareSendMessagesRequest: ({ id, messages }) => {
          const { locale, timeFormat } = useUiStore.getState();
          const { model, maxAttachmentBytes } = requestSettings.current;
          // This request tells it, once, however it ends.
          toTell.current.clear();
          return { body: { id, messages: recent(messages, maxAttachmentBytes), locale, timeFormat, model } };
        },
      }),
    [venueId],
  );

  const { messages, status, error, sendMessage, setMessages, stop, clearError, addToolApprovalResponse, addToolOutput } = useChat({
    transport,
    // Once every change of a step is approved or dismissed, the answers go to the server, which applies the approved ones.
    // The same goes for what was done here: the answer goes on once each has its result.
    sendAutomaticallyWhen: (chat) => lastAssistantMessageIsCompleteWithApprovalResponses(chat) || answeredHere(chat.messages, toTell.current),
    onToolCall: ({ toolCall }) => {
      const { toolName: name, toolCallId, input } = toolCall;
      if (!isAppTool(name)) return;
      const closed = () => gone.current || stopped.current.has(toolCallId);
      // Not waited for: the answer may be given only after the stream that asked has gone on.
      void runAppTool(name, input, { venueId, queryClient, closed }, navigation.current).then((output) => {
        if (closed()) return;
        // The panel covers the screen where it is not beside it.
        if (showsScreen(name, output) && !besideRef.current) setOpen(false);
        return addToolOutput({ tool: name, toolCallId, output });
      });
    },
  });

  const needsDocuments = draft.attachments.some(({ part }) => isDocumentType(part.mediaType)) ||
    messages.some((message) => message.parts.some((part) => part.type === "file" && isDocumentType(part.mediaType)));
  const models = catalog.data?.models ?? [];
  const eligible = needsDocuments ? models.filter((model) => model.documents) : models;
  const model = eligible.find((entry) => entry.id === selectedModel) ??
    eligible.find((entry) => entry.id === catalog.data?.defaultModel) ?? eligible[0];
  requestSettings.current = { model: model?.id, maxAttachmentBytes };

  // A file the server would not take, or the model could not read, would fail every later message too. So it leaves
  // the conversation with the message that brought it, unless that message also said something. Its name stays in
  // the notice. Only the turn that failed is touched: a file an earlier answer rests on stays.
  const errorCode = error ? chatErrorCode(error) : null;
  const fileProblem = errorCode === ATTACHMENT_REFUSED || errorCode === FILE_UNREADABLE || errorCode === FILE_KEPT;
  const [dropped, setDropped] = useState<{ error: Error; names: string[] }>();
  useEffect(() => {
    if (!error || !fileProblem || dropped?.error === error) return;
    const turn = unansweredTurn(messages);
    setDropped({ error, names: fileNames(turn?.message) });
    if (!turn) return;
    const parts = turn.message.parts.filter((part) => part.type !== "file");
    const said = parts.some((part) => part.type === "text" && part.text.trim());
    // The answer that failed left an empty message behind: it goes too.
    setMessages((current) =>
      current[turn.index] !== turn.message ? current : [...current.slice(0, turn.index), ...(said ? [{ ...turn.message, parts }] : [])],
    );
  }, [error, fileProblem, dropped, messages, setMessages]);
  // Until the effect has run, the names are still in the conversation.
  const unreadNames = dropped && dropped.error === error ? dropped.names : fileNames(unansweredTurn(messages)?.message);
  // With no file in the turn that failed, the failure is told like any other and can be tried again.
  const unreadFiles = fileProblem && (unreadNames.length > 0 || errorCode === ATTACHMENT_REFUSED) ? unreadNames : null;

  const [before, setBefore] = useState<Record<string, Reservation>>({});
  const remember = useCallback((callId: string, reservation: Reservation) => {
    setBefore((known) => (known[callId] === reservation ? known : { ...known, [callId]: reservation }));
  }, []);

  const [ready, setReady] = useState<Record<string, boolean>>({});
  const reportReady = useCallback((callId: string, isReady: boolean) => {
    setReady((known) => (known[callId] === isReady ? known : { ...known, [callId]: isReady }));
  }, []);

  // The SDK's functions and the conversation are new ones on every render; the timers of held changes need the current.
  const chat = useRef({ messages, respond: addToolApprovalResponse, answer: addToolOutput });
  chat.current = { messages, respond: addToolApprovalResponse, answer: addToolOutput };

  // An approved change with no way back waits here for a few seconds before its approval is sent: Undo in that window costs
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

  /**
   * Make a held change through the staff API. Its answer goes into the conversation, as if the server had run the
   * call; `notify` says it on the screen instead, for when the conversation is going away.
   */
  const sendDirectly = useCallback(
    async (callId: string, notify: boolean) => {
      const call = letGo(callId);
      if (!call) return;
      toTell.current.add(callId);
      setSentHere((ids) => [...ids, callId]);
      const output = await sendFinalChange(venueId, call, (id) => queryClient.getQueryData<Reservation>(["reservation", venueId, id]));
      if (notify) {
        const { ok, words } = sentWords({ ...call, output });
        if (ok) toast.success(words);
        else toast.error(words);
        void refreshVenueData(queryClient, venueId);
      }
      if (!gone.current) void chat.current.answer({ tool: call.name, toolCallId: callId, output });
    },
    [letGo, queryClient, venueId],
  );

  /**
   * The window closed: the change is made now, as its card said. The chat carries the approval, except while another
   * change of the step still waits for the person: its request would not leave before that one is decided.
   */
  const commit = useCallback(
    (callId: string) => {
      const waits = changesOf(chat.current.messages).some((call) => call.id !== callId && changePhase(call) === "pending");
      if (waits) {
        void sendDirectly(callId, false);
        return;
      }
      const call = letGo(callId);
      if (call?.approvalId) void chat.current.respond({ id: call.approvalId, approved: true });
    },
    [letGo, sendDirectly],
  );
  const commitAll = useCallback(() => {
    for (const callId of [...holding.current.keys()]) commit(callId);
  }, [commit]);

  /** Undo on a held change: the card asks for a decision again. */
  const release = useCallback((callId: string) => void letGo(callId), [letGo]);

  const decide = useCallback(
    (calls: ToolCall[], approved: boolean) => {
      for (const call of calls) {
        if (!call.approvalId) continue;
        if (approved && isFinal(changeKind(call))) {
          if (holding.current.has(call.id)) continue;
          const ms = undoWindow();
          // A window of 0 never closes on its own: tests flush it by closing the panel or sending a message.
          holding.current.set(call.id, { call, timer: ms > 0 ? setTimeout(() => commit(call.id), ms) : null, until: ms > 0 ? Date.now() + ms : null });
          setHeld((ids) => [...ids, call.id]);
          continue;
        }
        void chat.current.respond({ id: call.approvalId, approved });
      }
    },
    [commit],
  );

  // Closing the panel neither loses a held change the person applied nor cuts its Undo short: the window goes on
  // as the card promised, and Undo moves to a notice on the screen. Opening the panel again brings the card back.
  useEffect(() => {
    for (const [callId, entry] of holding.current) {
      if (open) {
        toast.dismiss(holdToast(callId));
        continue;
      }
      const words = heldWords(entry.call);
      toast.info(words.status, {
        id: holdToast(callId),
        description: words.note,
        duration: entry.until === null ? Number.POSITIVE_INFINITY : Math.max(0, entry.until - Date.now()) + 400,
        action: {
          label: say("assistant.undo"),
          onClick: () => {
            release(callId);
            toast.info(words.kept);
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
    // the approval, so the change the person applied is sent through the staff API instead.
    const sendAll = (notify: boolean) => Promise.all([...holding.current.keys()].map((callId) => sendDirectly(callId, notify))).then(() => undefined);
    // The browser may keep the page and show it again: the cards then say what became of each change.
    const onPageHide = () => void sendAll(false);
    // Signing out ends the session the change needs, so it is sent first, while the person may still send it.
    const stopWaitingForSignOut = onBeforeSignOut(() => sendAll(true));
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onPageHide);
      stopWaitingForSignOut();
      void sendAll(true);
    };
  }, [commitAll, sendDirectly]);

  const markUndone = useCallback(
    (callId: string, only?: string[]) => {
      const undone = only ? { undoneIds: only } : { undone: true };
      // The assistant reads this on its next turn, so it does not go on believing the change is in place.
      setMessages((current) =>
        rewriteCalls(current, (part) =>
          part.toolCallId === callId && part.state === "output-available" ? { ...part, output: { ...(part.output as object), ...undone } } : null,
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
  const pending = changes.filter((call) => changePhase(call) === "pending");
  const undecided = pending.filter((call) => !held.includes(call.id) && !sentHere.includes(call.id)).length;
  // A call that runs here counts too: its answer goes on by itself, and a message in between would overtake it.
  const here = runningHere(messages);
  const working = status === "submitted" || status === "streaming" || here.length > 0 || pending.some((call) => sentHere.includes(call.id));

  const stopAll = () => {
    for (const id of here) stopped.current.add(id);
    void stop();
    setMessages((current) =>
      rewriteCalls(current, (part) => (here.includes(part.toolCallId) ? { ...part, state: "output-error", errorText: STOPPED } : null)),
    );
  };

  // Every screen shows the venue again once a change has been applied (or has failed part of the way).
  const settled = changes.filter((call) => ["applied", "failed", "undone"].includes(changePhase(call))).length;
  const seen = useRef(settled);
  useEffect(() => {
    if (settled > seen.current) void refreshVenueData(queryClient, venueId);
    seen.current = settled;
  }, [settled, queryClient, venueId]);

  /**
   * Send what the person wrote. Changes left undecided are dismissed for them, never applied behind a new request. One
   * they approved whose answer never came may be in place, so it is not called dismissed.
   */
  const sendNow = useCallback(
    (value: AssistantSubmission) => {
      setMessages((current) =>
        rewriteCalls(current, (part) => {
          if (part.state === "approval-responded" && part.approval.approved) return { ...part, state: "output-error", errorText: OUTCOME_UNKNOWN };
          return part.state === "approval-requested" || part.state === "approval-responded"
            ? { ...part, state: "output-denied", approval: { ...part.approval, approved: false, reason: MOVED_ON } }
            : null;
        }),
      );
      void sendMessage(value);
    },
    [setMessages, sendMessage],
  );

  // A message written while a change was held waits here: the change the person applied goes first,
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
      // The rest of that step is dismissed, as a new message always does, so the step can be answered by the chat.
      for (const call of pending) {
        const approved = letGo(call.id) !== undefined;
        if (call.approvalId) void chat.current.respond({ id: call.approvalId, approved });
      }
      return;
    }
    sendNow(value);
  };

  const today = venueNow(venue.timezone).date;
  const session = useMemo<AssistantSession>(
    () => ({ venueId, role: venue.role, today, before, remember, ready, reportReady, decide, held, sentHere, release, markUndone, retry, working, undecided }),
    [venueId, venue.role, today, before, remember, ready, reportReady, decide, held, sentHere, release, markUndone, retry, working, undecided],
  );

  if (!open) return null;

  return (
    <AssistantSessionContext.Provider value={session}>
      <AssistantPanel onClose={() => setOpen(false)} onNewChat={messages.length > 0 ? onNewChat : undefined}>
        <Body status={assistantStatus}>
          <AssistantThread
            messages={messages}
            status={working && status === "ready" ? "streaming" : status}
            error={error}
            unreadFiles={unreadFiles}
            outbox={outbox}
            draft={draft}
            controls={catalog.isPending ? <Skeleton className="m-3 h-9" /> : (
              <AssistantModelPicker models={models} model={model} disabled={working || unsettled || held.length > 0 || outbox !== null}
                failed={catalog.isError} needsDocuments={needsDocuments} onChange={setSelectedModel} onRetry={() => void catalog.refetch()} />
            )}
            maxBytes={model && !catalog.isError ? maxAttachmentBytes : 0}
            documents={model?.documents ?? false}
            onSend={send}
            onStop={stopAll}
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
          {t("assistant.notSetUp.description")}
        </p>
      </div>
    );
  }
  return <>{children}</>;
}
