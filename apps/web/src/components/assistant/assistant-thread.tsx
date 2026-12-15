import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import type { ChatStatus, UIMessage } from "ai";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  CircleAlertIcon,
  HandIcon,
  LoaderCircleIcon,
  SparklesIcon,
  SquareIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useT, type MessageKey } from "@/i18n";
import { apiErrorText } from "@/lib/error-message";
import { ChangeCard } from "./change-card";
import { changePhase, changesOf, isWrite, shortDate, text, toToolCall, type ToolCall } from "./changes";
import { useAssistantSession } from "./session";

/** The longest message the server reads (`ASSISTANT_MAX_USER_TEXT`). */
const MAX_TEXT = 4000;

const SUGGESTIONS: MessageKey[] = [
  "assistant.suggestion.arrivals",
  "assistant.suggestion.move",
  "assistant.suggestion.book",
  "assistant.suggestion.seat",
];

const ACTIVITY: Record<string, MessageKey> = {
  getReservation: "assistant.activity.getReservation",
  getFloorStatus: "assistant.activity.getFloorStatus",
  findFreeTables: "assistant.activity.findFreeTables",
  getAvailableTimes: "assistant.activity.getAvailableTimes",
  listTables: "assistant.activity.listTables",
  listServices: "assistant.activity.listServices",
  listWaitlist: "assistant.activity.listWaitlist",
};

/** The conversation: what was said, what the assistant looked up, the changes it proposes, and the box to write in. */
export function AssistantThread({
  messages,
  status,
  error,
  outbox = null,
  onSend,
  onStop,
  onRetry,
}: {
  messages: UIMessage[];
  status: ChatStatus;
  error?: Error;
  /** A message the person sent that waits for a held cancellation to be applied first. */
  outbox?: string | null;
  onSend: (text: string) => void;
  onStop: () => void;
  onRetry: () => void;
}) {
  const t = useT();
  const { decide, working, undecided, held } = useAssistantSession();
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

  const send = (value: string) => {
    following.current = true;
    setAway(false);
    onSend(value);
  };

  const changes = changesOf(messages);
  const waiting = changes.filter((call) => changePhase(call) === "pending" && !held.includes(call.id));
  const queued = changes.some((call) => changePhase(call) === "queued");
  const last = messages.at(-1);
  const tail = last?.role === "assistant" ? last.parts.at(-1) : undefined;
  const quiet =
    status === "submitted" ||
    (status === "streaming" && (!tail || tail.type === "step-start" || (tail.type === "text" && !tail.text) || toToolCall(tail)?.output != null));
  const spoken = working ? t("assistant.thinking") : last?.role === "assistant" && messageText(last) ? t("assistant.replied") : "";

  return (
    <>
      <div className="relative min-h-0 flex-1">
        <div ref={scroller} onScroll={onScroll} className="h-full overflow-y-auto overscroll-contain">
          <div ref={content} className="flex min-h-full flex-col gap-4 px-4 py-4">
            {messages.length === 0 ? (
              <Welcome onPick={send} />
            ) : (
              messages.map((message, index) => (
                <Message key={message.id} message={message} live={working && index === messages.length - 1} />
              ))
            )}
            {outbox !== null && <Said text={outbox} waiting />}
            {quiet && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
                {t("assistant.thinking")}
              </p>
            )}
            {error && !working && (
              <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-danger-soft/60 px-3 py-2 text-sm">
                <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
                <p className="min-w-0 flex-1 break-words">{chatErrorText(error, t("assistant.error.generic"))}</p>
                <Button variant="outline" size="xs" onClick={onRetry}>
                  {t("common.tryAgain")}
                </Button>
              </div>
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
            <Button size="sm" disabled={working} onClick={() => decide(waiting, true)}>
              {t("assistant.applyAll", { count: waiting.length })}
            </Button>
          )}
        </div>
      )}
      <Composer working={working} blocked={queued && undecided > 0} onSend={send} onStop={onStop} />
    </>
  );
}

function Welcome({ onPick }: { onPick: (text: string) => void }) {
  const t = useT();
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
        {SUGGESTIONS.map((key) => (
          <li key={key}>
            <button
              type="button"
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
function Said({ text: value, waiting = false }: { text: string; waiting?: boolean }) {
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
      </p>
      {waiting && <p className="text-xs text-muted-foreground">{t("assistant.outbox")}</p>}
    </div>
  );
}

function Message({ message, live }: { message: UIMessage; live: boolean }) {
  if (message.role === "user") return <Said text={messageText(message)} />;
  if (message.role !== "assistant") return null;

  // Lookups that follow each other read as one short list, not as separate blocks.
  const blocks: ReactNode[] = [];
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
    if (failed) return t("assistant.activity.failed");
    if (call.name === "listReservations") {
      const date = text(call.input.date);
      return !date || date === today ? t("assistant.activity.listReservationsToday") : t("assistant.activity.listReservations", { date: shortDate(date) });
    }
    if (call.name === "findReservations") {
      const name = text(call.input.name);
      return name ? t("assistant.activity.findReservations", { name }) : t("assistant.activity.other");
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

/** The server answers a refused chat with an API error body; anything else is a failure with no words of its own. */
function chatErrorText(error: Error, fallback: string): string {
  try {
    const code = (JSON.parse(error.message) as { code?: unknown } | null)?.code;
    if (typeof code === "string") return apiErrorText(code) ?? fallback;
  } catch {
    // Not an API error body.
  }
  return fallback;
}

function Composer({
  working,
  blocked,
  onSend,
  onStop,
}: {
  working: boolean;
  blocked: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
}) {
  const t = useT();
  const [value, setValue] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const ready = value.trim().length > 0 && !working && !blocked;

  useEffect(() => {
    field.current?.focus();
  }, []);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!ready) return;
    onSend(value.trim());
    setValue("");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends; Shift+Enter is a new line; Enter that confirms an IME composition is neither.
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  return (
    <form onSubmit={submit} className="border-t bg-background px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="rounded-xl border border-input bg-card shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
        <textarea
          ref={field}
          rows={1}
          value={value}
          maxLength={MAX_TEXT}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={onKeyDown}
          aria-label={t("assistant.input.label")}
          aria-describedby="assistant-input-hint"
          placeholder={t("assistant.input.placeholder")}
          className="block field-sizing-content max-h-40 min-h-11 w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-base outline-none placeholder:text-muted-foreground md:text-sm"
        />
        <div className="flex items-center justify-end gap-2 px-2 pb-2 sm:justify-between">
          {/* The keys are for a keyboard: a phone shows this line only when it has something to say. */}
          <p id="assistant-input-hint" className={cn("min-w-0 pl-1 text-xs text-muted-foreground", !blocked && "max-sm:sr-only")}>
            {blocked ? t("assistant.input.decideFirst") : t("assistant.input.hint")}
          </p>
          {working ? (
            <Button type="button" variant="secondary" size="icon-sm" className="rounded-full" aria-label={t("assistant.stop")} onClick={onStop}>
              <SquareIcon className="size-3 fill-current" />
            </Button>
          ) : (
            <Button type="submit" size="icon-sm" className="rounded-full" aria-label={t("assistant.send")} disabled={!ready}>
              <ArrowUpIcon />
            </Button>
          )}
        </div>
      </div>
      <p className="mt-2 text-center text-[0.6875rem] leading-4 text-balance text-muted-foreground">{t("assistant.disclaimer")}</p>
    </form>
  );
}
