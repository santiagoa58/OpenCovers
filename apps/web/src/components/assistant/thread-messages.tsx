import { Fragment, type ReactNode } from "react";
import type { FileUIPart, UIMessage } from "ai";
import { CheckIcon, LoaderCircleIcon, TriangleAlertIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { readUrlParam } from "@/lib/url-state";
import { useAssistantStore } from "@/stores/assistant-store";
import { attachmentKind } from "@/lib/assistant-files";
import { lookupWords } from "./activity-words";
import { AttachmentIcon } from "./assistant-composer";
import { ChangeCard } from "./change-card";
import { isWrite, toToolCall, type ToolCall } from "./changes";
import { isFileNote, type FileNote } from "./kept-messages";
import { isPlanTool } from "./plan-tools";
import { useAssistantSession } from "./session";
import { messageText } from "./thread-text";
import { useBeside } from "./use-beside";

/**
 * Something the person said. `waiting` is a message that will be sent once a held cancellation has been applied.
 * `fresh`: it was just said, so it arrives rather than being there.
 */
export function Said({
  text: value,
  files = [],
  notes = [],
  waiting = false,
  fresh = false,
}: {
  text: string;
  files?: FileUIPart[];
  /** Files sent in an earlier visit: only their names and kinds are kept. */
  notes?: FileNote[];
  waiting?: boolean;
  fresh?: boolean;
}) {
  const t = useT();
  const sent = files.length + notes.length;
  return (
    <div className={cn("flex flex-col items-end gap-1", fresh && "animate-enter")}>
      {sent > 0 && (
        <ul className={cn("flex max-w-[85%] flex-wrap justify-end gap-1.5", waiting && "opacity-70")}>
          {files.map((file) => (
            <SentFile key={file.url} name={file.filename} mediaType={file.mediaType} url={file.url} />
          ))}
          {notes.map((note) => (
            <SentFile key={note.id} name={note.data.name} mediaType={note.data.mediaType} />
          ))}
        </ul>
      )}
      {(value || sent === 0) && (
        <p
          className={cn(
            "max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 text-sm break-words whitespace-pre-wrap text-primary-foreground",
            waiting && "opacity-70",
          )}
        >
          <span className="sr-only">{`${t("assistant.you")}: `}</span>
          {value}
        </p>
      )}
      {waiting && <p className="text-xs text-muted-foreground">{t("assistant.outbox")}</p>}
    </div>
  );
}

/** A file the person sent: a photo as a small picture of itself, any other file (or one no longer kept) as its mark and name. */
function SentFile({ name: given, mediaType, url }: { name?: string; mediaType: string; url?: string }) {
  const t = useT();
  const name = given ?? t("assistant.attachment.unnamed");
  const said = t("assistant.attachment.sent", { name });
  if (attachmentKind(mediaType) === "image" && url) {
    return (
      <li>
        <img src={url} alt={said} className="block max-h-40 max-w-full rounded-xl border object-contain" />
      </li>
    );
  }
  return (
    <li className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border bg-card px-2.5 py-1.5 text-xs">
      <AttachmentIcon mediaType={mediaType} className="text-muted-foreground" />
      <span className="sr-only">{said}</span>
      <span aria-hidden="true" className="min-w-0 truncate" title={name}>
        {name}
      </span>
    </li>
  );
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

/** The mark of a lookup: it is running, it failed, or it is done. */
function lookupIcon(failed: boolean, running: boolean) {
  if (failed) return TriangleAlertIcon;
  return running ? LoaderCircleIcon : CheckIcon;
}

/** One line for something the assistant read: enough to see what an answer rests on. */
function Lookup({ call, live }: { call: ToolCall; live: boolean }) {
  const t = useT();
  const { today } = useAssistantSession();
  const running = call.output === null && call.state !== "output-error";
  const failed = call.state === "output-error" || (call.output !== null && call.output.ok !== true);
  // A lookup that was cut short (the person pressed Stop) says nothing: there is no result to report.
  if (running && !live) return null;
  const Icon = lookupIcon(failed, running);

  return (
    <li className="flex items-center gap-2 text-xs text-muted-foreground">
      <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", running && "animate-spin", failed && "text-warning")} />
      <span className="min-w-0 truncate">{lookupWords(call, failed, today, t)}</span>
    </li>
  );
}

/** The parts of an assistant message as blocks. Lookups that follow each other read as one short list. */
function blocksOf(message: UIMessage, live: boolean): ReactNode[] {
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
  return blocks;
}

/** One message of the thread. `fresh`: it came while the thread was open, so it arrives rather than being there. */
export function Message({ message, live, fresh = false }: { message: UIMessage; live: boolean; fresh?: boolean }) {
  const t = useT();
  const beside = useBeside();
  const setCollapsed = useAssistantStore((state) => state.setCollapsed);
  if (message.role === "user") {
    const notes = message.parts.filter(isFileNote);
    return <Said text={messageText(message)} files={message.parts.filter((part) => part.type === "file")} notes={notes} fresh={fresh} />;
  }
  if (message.role !== "assistant") return null;

  const blocks = blocksOf(message, live);
  const planned = message.parts.map(toToolCall).some((call) => call !== null && isPlanTool(call.name) && call.output?.ok === true);
  // The worksheet is behind the panel on a phone or a tablet, so the answer about it carries the way there.
  if (planned && !live && !beside && readUrlParam("plan")) {
    blocks.push(
      <Button key="plan" variant="outline" size="sm" className="min-h-11 sm:min-h-8" onClick={() => setCollapsed(true)}>
        {t("assistant.showPlan")}
      </Button>,
    );
  }

  return blocks.length > 0 ? <div className={cn("space-y-2.5", fresh && "animate-enter")}>{blocks}</div> : null;
}
