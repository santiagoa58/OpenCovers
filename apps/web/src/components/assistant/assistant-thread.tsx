import { type ReactNode, useState } from "react";
import type { ChatStatus, UIMessage } from "ai";
import { ArrowDownIcon, HandIcon, LoaderCircleIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT, type Translate } from "@/i18n";
import { AssistantComposer } from "./assistant-composer";
import type { AssistantDraft, AssistantSubmission } from "./assistant-draft";
import { changePhase, changesOf, toToolCall, type ToolCall } from "./changes";
import { useAssistantSession } from "./session";
import { ThreadError } from "./thread-errors";
import { planDaysByMessage } from "./plan-days";
import { Message, Said } from "./thread-messages";
import { messageText } from "./thread-text";
import { useFollowEnd } from "./use-follow-end";
import { Welcome } from "./welcome";

/** Whether the assistant is at work with nothing yet to show for it, so a line says so. */
function isQuiet(status: ChatStatus, messages: UIMessage[]): boolean {
  if (status === "submitted") return true;
  if (status !== "streaming") return false;
  const last = messages.at(-1);
  const tail = last?.role === "assistant" ? last.parts.at(-1) : undefined;
  return !tail || tail.type === "step-start" || (tail.type === "text" && !tail.text) || toToolCall(tail)?.output != null;
}

/** What a screen reader is told of the conversation, since the screen itself does not announce it. */
function spokenOf(working: boolean, messages: UIMessage[], t: Translate): string {
  if (working) return t("assistant.thinking");
  const last = messages.at(-1);
  return last?.role === "assistant" && messageText(last) ? t("assistant.replied") : "";
}

/** What still waits for the person stays in view while they read back through the conversation. */
function WaitingBar({ waiting, working, onReview }: { waiting: ToolCall[]; working: boolean; onReview: () => void }) {
  const t = useT();
  const { decide, ready } = useAssistantSession();
  return (
    <div data-testid="assistant-waiting" className="flex items-center gap-2 border-t bg-accent/60 px-3 py-2 text-accent-foreground">
      <HandIcon aria-hidden="true" className="size-4 shrink-0" />
      <p className="min-w-0 flex-1 text-sm font-medium">{t("assistant.pendingCount", { count: waiting.length })}</p>
      <Button variant="ghost" size="sm" onClick={onReview}>
        {t("assistant.review")}
      </Button>
      {waiting.length > 1 && (
        // Only once every card has shown what it would do: nothing is applied that the person could not see.
        <Button size="sm" disabled={working || !waiting.every((call) => ready[call.id])} onClick={() => decide(waiting, true)}>
          {t("assistant.applyAll", { count: waiting.length })}
        </Button>
      )}
    </div>
  );
}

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
  const { working, held, sentHere } = useAssistantSession();
  const end = useFollowEnd(messages, status, error, working);
  // What was already said when the thread opened is there; what comes after arrives.
  const [opened] = useState(messages.length);
  const changes = changesOf(messages);
  const plans = planDaysByMessage(messages);
  const waiting = changes.filter((call) => changePhase(call) === "pending" && !held.includes(call.id) && !sentHere.includes(call.id));

  const send = (value: AssistantSubmission) => {
    end.follow();
    onSend(value);
  };

  return (
    <>
      <div className="relative min-h-0 flex-1">
        <div ref={end.scroller} onScroll={end.onScroll} className="h-full overflow-y-auto overscroll-contain">
          <div ref={end.content} className="flex min-h-full flex-col gap-4 px-4 py-4">
            {messages.length === 0 ? (
              <Welcome onPick={(text) => send({ text, files: [] })} disabled={!maxBytes || working} />
            ) : (
              messages.map((message, index) => (
                <Message key={message.id} message={message} live={working && index === messages.length - 1} fresh={index >= opened} plans={plans.get(message.id)} />
              ))
            )}
            {outbox !== null && <Said text={outbox.text} files={outbox.files} waiting fresh />}
            {isQuiet(status, messages) && (
              <p className="flex animate-fade items-center gap-2 text-sm text-muted-foreground">
                <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
                {t("assistant.thinking")}
              </p>
            )}
            {error && !working && <ThreadError error={error} unreadFiles={unreadFiles} onRetry={onRetry} />}
          </div>
        </div>
        {end.away && (
          <Button
            variant="outline"
            size="icon-sm"
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-background shadow-md"
            aria-label={t("assistant.jumpToLatest")}
            onClick={() => {
              end.follow();
              end.toEnd();
            }}
          >
            <ArrowDownIcon />
          </Button>
        )}
      </div>
      <p role="status" aria-live="polite" className="sr-only">
        {spokenOf(working, messages, t)}
      </p>
      {waiting.length > 0 && <WaitingBar waiting={waiting} working={working} onReview={end.showFirstPending} />}
      <AssistantComposer working={working} blocked={outbox !== null} controls={controls}
        draft={draft} maxBytes={maxBytes} documents={documents} onSend={send} onStop={onStop} />
    </>
  );
}
