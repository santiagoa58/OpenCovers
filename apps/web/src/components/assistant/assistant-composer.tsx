import { useEffect, useRef, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUpIcon, FileSpreadsheetIcon, FileTextIcon, ImageIcon, PaperclipIcon, SquareIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n";
import { attachmentAccept, attachmentKind, type AttachmentKind } from "@/lib/assistant-files";
import type { AssistantDraft, AssistantSubmission } from "./assistant-draft";
import { FieldMessage } from "@/components/form-parts";

const MAX_TEXT = 20_000;

const KIND_ICONS: Record<AttachmentKind, typeof ImageIcon> = { image: ImageIcon, sheet: FileSpreadsheetIcon, document: FileTextIcon };

/** The mark of an attached file: what kind of thing it is, next to its name. */
export function AttachmentIcon({ mediaType, className }: { mediaType: string; className?: string }) {
  const Icon = KIND_ICONS[attachmentKind(mediaType)];
  return <Icon aria-hidden="true" className={cn("size-4 shrink-0", className)} />;
}

export function AssistantComposer({ working, blocked, draft, maxBytes, documents, controls, onSend, onStop }: {
  /** What sits in the box beside the attach button: the choice of the model. */
  controls?: ReactNode;
  working: boolean;
  blocked: boolean;
  draft: AssistantDraft;
  maxBytes: number;
  /** Whether the model in use reads documents; every model reads images. */
  documents: boolean;
  onSend: (message: AssistantSubmission) => void;
  onStop: () => void;
}) {
  const t = useT();
  const field = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const ready = Boolean(draft.text.trim() || draft.attachments.length) && !working && !blocked && !draft.reading && maxBytes > 0;

  useEffect(() => {
    field.current?.focus();
  }, []);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (ready) onSend(draft.take());
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }

  return (
    <form onSubmit={submit} className="border-t bg-background px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {draft.attachments.length > 0 && (
        <>
          <ul aria-label={t("assistant.attachment.attached")} className="mb-2 flex max-h-28 flex-wrap gap-1 overflow-y-auto">
            {draft.attachments.map(({ id, part }) => (
              <li key={id} className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border bg-card pl-2 text-xs">
                <AttachmentIcon mediaType={part.mediaType} className="text-muted-foreground" />
                <span className="max-w-44 min-w-0 truncate" title={part.filename}>{part.filename}</span>
                <Button type="button" size="icon" variant="ghost" aria-label={t("assistant.attachment.remove", { name: part.filename ?? "" })} onClick={() => draft.remove(id)}>
                  <XIcon />
                </Button>
              </li>
            ))}
          </ul>
          <p className="mb-2 text-xs text-muted-foreground">{t("assistant.attachment.privacy")}</p>
        </>
      )}
      {draft.error && <FieldMessage className="mb-2 text-xs">{draft.error}</FieldMessage>}
      <div className="rounded-xl border border-input bg-card shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
        <Textarea
          ref={field}
          rows={1}
          value={draft.text}
          maxLength={MAX_TEXT}
          onChange={(event) => draft.setText(event.target.value)}
          onKeyDown={onKeyDown}
          aria-label={t("assistant.input.label")}
          aria-describedby="assistant-input-hint"
          placeholder={t("assistant.input.placeholder")}
          // The box around it draws the border and the ring, so the field itself draws none.
          className="block max-h-40 min-h-11 resize-none rounded-none border-0 bg-transparent px-3 pt-2.5 pb-1 shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        <div className="flex items-center gap-2 px-2 pb-2">
          <input ref={fileInput} type="file" accept={attachmentAccept(documents)} multiple hidden
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = "";
              void draft.add(files, maxBytes, documents);
            }} />
          <Button type="button" variant="ghost" size="icon" aria-label={t("assistant.attachment.add")}
            className="size-11" disabled={!maxBytes || draft.reading} onClick={() => fileInput.current?.click()}>
            <PaperclipIcon />
          </Button>
          <div className="flex min-w-0 flex-1">{controls}</div>
          <p id="assistant-input-hint" className="sr-only">
            {t("assistant.input.hint")}
          </p>
          {working ? (
            <Button type="button" variant="secondary" size="icon" className="ml-auto rounded-full sm:size-8" aria-label={t("assistant.stop")} onClick={onStop}>
              <SquareIcon className="size-3 fill-current" />
            </Button>
          ) : (
            <Button type="submit" size="icon" className="ml-auto rounded-full sm:size-8" aria-label={t("assistant.send")} disabled={!ready}>
              <ArrowUpIcon />
            </Button>
          )}
        </div>
      </div>
      {/* TODO(a11y): the disclaimer is 11px (text-[0.6875rem]); phone text should be at least 12px (text-xs). */}
      <p className="mt-2 text-center text-[0.6875rem] leading-4 text-balance text-muted-foreground">{t("assistant.disclaimer")}</p>
    </form>
  );
}
