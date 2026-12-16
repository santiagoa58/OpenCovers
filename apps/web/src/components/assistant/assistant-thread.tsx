import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { ChatStatus, FileUIPart, UIMessage } from "ai";
import {
  ArrowDownIcon,
  CheckIcon,
  HandIcon,
  LoaderCircleIcon,
  SparklesIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { cn } from "cn";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { viewLabel } from "@/components/layout/sidebar";
import { useT, type MessageKey } from "@/i18n";
import { ATTACHMENT_REFUSED, chatErrorCode, FILE_KEPT } from "@/lib/assistant-api";
import { apiErrorText } from "@/lib/error-message";
import { readUrlParam } from "@/lib/url-state";
import { useAssistantStore } from "@/stores/assistant-store";
import { ChangeCard } from "./change-card";
import { changePhase, changesOf, isWrite, shortDate, text, toToolCall, type ToolCall } from "./changes";
import { SCREENS } from "./app-tools";
import { isPlanTool } from "./plan-tools";
import { useAssistantSession } from "./session";
import { useBeside } from "./assistant-panel";
import { AssistantComposer } from "./assistant-composer";
import type { AssistantDraft, AssistantSubmission } from "./assistant-draft";

const SUGGESTIONS: MessageKey[] = ["assistant.suggestion.arrivals", "assistant.suggestion.week", "assistant.suggestion.book"];

const ACTIVITY: Record<string, MessageKey> = {
  explainTime: "assistant.activity.explainTime",
  getSettings: "assistant.activity.getSettings",
  listTeam: "assistant.activity.listTeam",
  getLayouts: "assistant.activity.getLayouts",
  getReservation: "assistant.activity.getReservation",
  getFloorStatus: "assistant.activity.getFloorStatus",
  findFreeTables: "assistant.activity.findFreeTables",
  getAvailableTimes: "assistant.activity.getAvailableTimes",
  listTables: "assistant.activity.listTables",
  listServices: "assistant.activity.listServices",
  listWaitlist: "assistant.activity.listWaitlist",
  openSeatingPlan: "assistant.activity.openSeatingPlan",
  readSeatingPlan: "assistant.activity.readSeatingPlan",
  editSeatingPlan: "assistant.activity.editSeatingPlan",
  suggestSeatingPlan: "assistant.activity.suggestSeatingPlan",
  reportGuestList: "assistant.activity.reportGuestList",
};

/** The conversation: what was said, what the assistant looked up, the changes it proposes, and the box to write in. */
export function AssistantThread({
  messages,
  status,
  error,
  unreadFiles = null,
  outbox = null,
  draft,
  controls,
  maxBytes,
  documents,
  onSend,
  onStop,
  onRetry,
}: {
  messages: UIMessage[];
  status: ChatStatus;
  error?: Error;
  /** When the error is about the files of the last message: their names, which have left the conversation. */
  unreadFiles?: string[] | null;
  /** A message the person sent that waits for a held cancellation to be applied first. */
  outbox?: AssistantSubmission | null;
  draft: AssistantDraft;
  controls: ReactNode;
  maxBytes: number;
  documents: boolean;
  onSend: (message: AssistantSubmission) => void;
  onStop: () => void;
  onRetry: () => void;
}) {
  const t = useT();
  const { decide, working, undecided, held, sentHere, ready } = useAssistantSession();
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  // Follow the conversation only while the person is at its end: scrolling up to read stops the following.
  const following = useRef(true);
  const [away, setAway] = useState(false);

  const toEnd = useCallback(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: every new message, state or error can add height.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !following.current) return;
    // Changes to approve are read from the first one down, so the answer stops there instead of at its last line.
    const first = working ? null : el.querySelector("[data-pending-change]");
    if (first) el.scrollTop += first.getBoundingClientRect().top - el.getBoundingClientRect().top - 12;
    else toEnd();
  }, [messages, status, error]);

  // A preview grows when its reservation arrives, which is no change to the messages.
  useEffect(() => {
    if (!content.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (following.current) toEnd();
    });
    observer.observe(content.current);
    return () => observer.disconnect();
  }, [toEnd]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    following.current = atEnd;
    setAway(!atEnd);
  };

  const send = (value: AssistantSubmission) => {
    following.current = true;
    setAway(false);
    onSend(value);
  };

  const changes = changesOf(messages);
  const waiting = changes.filter((call) => changePhase(call) === "pending" && !held.includes(call.id) && !sentHere.includes(call.id));
  const queued = changes.some((call) => changePhase(call) === "queued");
  const last = messages.at(-1);
  const tail = last?.role === "assistant" ? last.parts.at(-1) : undefined;
  const quiet =
    status === "submitted" ||
    (status === "streaming" && (!tail || tail.type === "step-start" || (tail.type === "text" && !tail.text) || toToolCall(tail)?.output != null));
  const spoken = working ? t("assistant.thinking") : last?.role === "assistant" && messageText(last) ? t("assistant.replied") : "";

  return (
    <>
      {controls}
      <div className="relative min-h-0 flex-1">
        <div ref={scroller} onScroll={onScroll} className="h-full overflow-y-auto overscroll-contain">
          <div ref={content} className="flex min-h-full flex-col gap-4 px-4 py-4">
            {messages.length === 0 ? (
              <Welcome onPick={(text) => send({ text, files: [] })} disabled={!maxBytes || working} />
            ) : (
              messages.map((message, index) => (
                <Message key={message.id} message={message} live={working && index === messages.length - 1} />
              ))
            )}
            {outbox !== null && <Said text={outbox.text} files={outbox.files} waiting />}
            {quiet && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
                {t("assistant.thinking")}
              </p>
            )}
            {error && !working && unreadFiles !== null && (
              // Sending the same file again would end the same way, so the way out is in the words, not a button.
              <InlineAlert>
                {chatErrorCode(error) === ATTACHMENT_REFUSED
                  ? t("assistant.error.attachment")
                  : chatErrorCode(error) === FILE_KEPT
                    ? chatErrorText(error, t("assistant.error.generic"))
                  : unreadFiles.length === 1 && unreadFiles[0]
                    ? t("assistant.error.fileUnreadable", { name: unreadFiles[0] })
                    : t("assistant.error.filesUnreadable")}
              </InlineAlert>
            )}
            {error && !working && unreadFiles === null && (
              <InlineAlert
                action={
                  <Button variant="outline" size="sm" onClick={onRetry}>
                    {t("common.tryAgain")}
                  </Button>
                }
              >
                {chatErrorText(error, t("assistant.error.generic"))}
              </InlineAlert>
            )}
          </div>
        </div>
        {away && (
          <Button
            variant="outline"
            size="icon-sm"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-background shadow-md"
            aria-label={t("assistant.jumpToLatest")}
            onClick={() => {
              following.current = true;
              setAway(false);
              toEnd();
            }}
          >
            <ArrowDownIcon />
          </Button>
        )}
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {spoken}
      </p>
      {waiting.length > 0 && (
        // What still waits for the person stays in view while they read back through the conversation.
        <div data-testid="assistant-waiting" className="flex items-center gap-2 border-t bg-accent/60 px-3 py-2 text-accent-foreground">
          <HandIcon aria-hidden="true" className="size-4 shrink-0" />
          <p className="min-w-0 flex-1 text-sm font-medium">{t("assistant.pendingCount", { count: waiting.length })}</p>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              following.current = false;
              scroller.current?.querySelector("[data-pending-change]")?.scrollIntoView({ block: "center", behavior: "smooth" });
            }}
          >
            {t("assistant.review")}
          </Button>
          {waiting.length > 1 && (
            // Only once every card has shown what it would do: nothing is applied that the person could not see.
            <Button size="sm" disabled={working || !waiting.every((call) => ready[call.id])} onClick={() => decide(waiting, true)}>
              {t("assistant.applyAll", { count: waiting.length })}
            </Button>
          )}
        </div>
      )}
      <AssistantComposer working={working} blocked={outbox !== null || (queued && undecided > 0)}
        draft={draft} maxBytes={maxBytes} documents={documents} onSend={send} onStop={onStop} />
    </>
  );
}

function Welcome({ onPick, disabled }: { onPick: (text: string) => void; disabled: boolean }) {
  const t = useT();
  const { role } = useAssistantSession();
  // The last one shows what this person may ask for beyond looking things up.
  const suggestions: MessageKey[] = [...SUGGESTIONS, role === "admin" ? "assistant.suggestion.close" : "assistant.suggestion.move"];
  return (
    <div className="flex flex-1 flex-col justify-center gap-5 py-6">
      <div className="space-y-2 text-center">
        <span aria-hidden="true" className="mx-auto flex size-11 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
          <SparklesIcon className="size-5" />
        </span>
        <p className="text-lg font-semibold">{t("assistant.empty.title")}</p>
        <p className="mx-auto max-w-[19rem] text-sm text-muted-foreground">{t("assistant.empty.description")}</p>
      </div>
      <ul className="space-y-2">
        {suggestions.map((key) => (
          <li key={key}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(t(key))}
              className="w-full rounded-xl border bg-card px-3.5 py-2.5 text-left text-sm shadow-xs transition-colors outline-none hover:border-ring/50 hover:bg-accent hover:text-accent-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {t(key)}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function messageText(message: UIMessage): string {
  return message.parts.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** Something the person said. `waiting` is a message that will be sent once a held cancellation has been applied. */
function Said({ text: value, files = [], waiting = false }: { text: string; files?: FileUIPart[]; waiting?: boolean }) {
  const t = useT();
  return (
    <div className="flex flex-col items-end gap-1">
      <p
        className={cn(
          "max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm break-words whitespace-pre-wrap text-primary-foreground",
          waiting && "opacity-70",
        )}
      >
        <span className="sr-only">{`${t("assistant.you")}: `}</span>
        {value}
        {files.length > 0 && (
          <span className="mt-1 block break-all text-xs opacity-90">
            {files.map((file) => t("assistant.attachment.sent", { name: file.filename ?? t("assistant.attachment.unnamed") })).join("\n")}
          </span>
        )}
      </p>
      {waiting && <p className="text-xs text-muted-foreground">{t("assistant.outbox")}</p>}
    </div>
  );
}

function Message({ message, live }: { message: UIMessage; live: boolean }) {
  const t = useT();
  const beside = useBeside();
  const setOpen = useAssistantStore((state) => state.setOpen);
  if (message.role === "user") return <Said text={messageText(message)} files={message.parts.filter((part) => part.type === "file")} />;
  if (message.role !== "assistant") return null;

  // Lookups that follow each other read as one short list, not as separate blocks.
  const blocks: ReactNode[] = [];
  const planned = message.parts.map(toToolCall).some((call) => call !== null && isPlanTool(call.name) && call.output?.ok === true);
  let lookups: ToolCall[] = [];
  const flush = (key: string) => {
    if (lookups.length === 0) return;
    blocks.push(
      <ul key={key} className="space-y-1">
        {lookups.map((call) => (
          <Lookup key={call.id} call={call} live={live} />
        ))}
      </ul>,
    );
    lookups = [];
  };
  message.parts.forEach((part, index) => {
    const key = `${message.id}-${index}`;
    const call = toToolCall(part);
    if (call && !isWrite(call)) {
      lookups.push(call);
      return;
    }
    if (part.type !== "text" && !call) return;
    flush(`${key}-lookups`);
    if (call) blocks.push(<ChangeCard key={call.id} call={call} />);
    else if (part.type === "text" && part.text.trim()) blocks.push(<Prose key={key} text={part.text} />);
  });
  flush(`${message.id}-lookups`);
  // The worksheet is behind the panel on a phone or a tablet, so the answer about it carries the way there.
  if (planned && !live && !beside && readUrlParam("plan")) {
    blocks.push(
      <Button key="plan" variant="outline" size="sm" className="min-h-11 sm:min-h-8" onClick={() => setOpen(false)}>
        {t("assistant.showPlan")}
      </Button>,
    );
  }

  return blocks.length > 0 ? <div className="space-y-2.5">{blocks}</div> : null;
}

/** The assistant's words. It is told to write plain text; bold is the one mark models add anyway, so it is honoured. */
function Prose({ text: value }: { text: string }) {
  return (
    <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">
      {value.split(/(\*\*[^*\n]+\*\*)/g).map((piece, index) => {
        const key = `${index}-${piece.length}`;
        return piece.startsWith("**") && piece.endsWith("**") && piece.length > 4 ? (
          <strong key={key} className="font-semibold">
            {piece.slice(2, -2)}
          </strong>
        ) : (
          <Fragment key={key}>{piece}</Fragment>
        );
      })}
    </p>
  );
}

/** One line for something the assistant read: enough to see what an answer rests on. */
function Lookup({ call, live }: { call: ToolCall; live: boolean }) {
  const t = useT();
  const { today } = useAssistantSession();
  const running = call.output === null && call.state !== "output-error";
  const failed = call.state === "output-error" || (call.output !== null && call.output.ok !== true);
  // A lookup that was cut short (the person pressed Stop) says nothing: there is no result to report.
  if (running && !live) return null;

  const label = (): string => {
    if (failed) return t(isPlanTool(call.name) ? "assistant.activity.planFailed" : call.name === "openScreen" ? "assistant.activity.screenFailed" : "assistant.activity.failed");
    if (call.name === "findReservations") {
      const name = text(call.input.name);
      if (name) return t("assistant.activity.findReservations", { name });
      // The server says which days it looked at when the call left them open.
      const from = text(call.output?.dateFrom) ?? text(call.input.dateFrom) ?? today;
      const to = text(call.output?.dateTo) ?? text(call.input.dateTo);
      if (from === to) return from === today ? t("assistant.activity.reservationsToday") : t("assistant.activity.reservationsOn", { date: shortDate(from) });
      if (to) return t("assistant.activity.reservationsBetween", { from: shortDate(from), to: shortDate(to) });
      return from === today ? t("assistant.activity.reservationsUpcoming") : t("assistant.activity.reservationsFrom", { date: shortDate(from) });
    }
    if (call.name === "openScreen") {
      const view = SCREENS[String(call.input.screen)]?.view;
      return view ? t("assistant.activity.openScreen", { screen: viewLabel(view) }) : t("assistant.activity.other");
    }
    return t(ACTIVITY[call.name] ?? "assistant.activity.other");
  };
  const Icon = failed ? TriangleAlertIcon : running ? LoaderCircleIcon : CheckIcon;

  return (
    <li className="flex items-center gap-2 text-xs text-muted-foreground">
      <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", running && "animate-spin", failed && "text-warning")} />
      <span className="min-w-0 truncate">{label()}</span>
    </li>
  );
}

/** The words for the code a failed chat carries; a failure with no code, or one the app has no words for, gets the fallback. */
function chatErrorText(error: Error, fallback: string): string {
  const code = chatErrorCode(error);
  return (code && apiErrorText(code)) || fallback;
}
