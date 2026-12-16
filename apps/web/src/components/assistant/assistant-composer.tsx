import { useEffect, useRef, type FormEvent, type KeyboardEvent } from "react";
import { ArrowUpIcon, PaperclipIcon, SquareIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { AssistantDraft, AssistantSubmission } from "./assistant-draft";
import { FieldMessage } from "@/components/form-parts";

const MAX_TEXT = 4000;

export function AssistantComposer({ working, blocked, draft, maxBytes, pdf, onSend, onStop }: {
  working: boolean;
  blocked: boolean;
  draft: AssistantDraft;
  maxBytes: number;
  pdf: boolean;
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
        <ul aria-label={t("assistant.attachment.attached")} className="mb-2 flex max-h-24 flex-wrap gap-1 overflow-y-auto">
          {draft.attachments.map(({ id, part }) => (
            <li key={id} className="inline-flex min-w-0 items-center gap-1 rounded-lg border bg-card pl-2 text-xs">
              <span className="max-w-44 truncate" title={part.filename}>{part.filename}</span>
              <Button type="button" size="icon-sm" variant="ghost" aria-label={t("assistant.attachment.remove", { name: part.filename ?? "" })} onClick={() => draft.remove(id)}>
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {draft.error && <FieldMessage className="mb-2 text-xs">{draft.error}</FieldMessage>}
      <div className="rounded-xl border border-input bg-card shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
        <textarea
          ref={field}
          rows={1}
          value={draft.text}
          maxLength={MAX_TEXT}
          onChange={(event) => draft.setText(event.target.value)}
          onKeyDown={onKeyDown}
          aria-label={t("assistant.input.label")}
          aria-describedby="assistant-input-hint"
          placeholder={t("assistant.input.placeholder")}
          className="block field-sizing-content max-h-40 min-h-11 w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-base outline-none placeholder:text-muted-foreground md:text-sm"
        />
        <div className="flex items-center gap-2 px-2 pb-2">
          <input ref={fileInput} type="file" accept={pdf ? "image/*,application/pdf" : "image/*"} multiple hidden
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = "";
              void draft.add(files, maxBytes, pdf);
            }} />
          <Button type="button" variant="ghost" size="icon" aria-label={t("assistant.attachment.add")}
            className="size-11" disabled={!maxBytes || draft.reading} onClick={() => fileInput.current?.click()}>
            <PaperclipIcon />
          </Button>
          <p id="assistant-input-hint" className={cn("min-w-0 flex-1 text-xs text-muted-foreground", !blocked && "max-sm:sr-only")}>
            {blocked ? t("assistant.input.decideFirst") : t("assistant.input.hint")}
          </p>
          {working ? (
            <Button type="button" variant="secondary" size="icon-sm" className="ml-auto rounded-full" aria-label={t("assistant.stop")} onClick={onStop}>
              <SquareIcon className="size-3 fill-current" />
            </Button>
          ) : (
            <Button type="submit" size="icon-sm" className="ml-auto rounded-full" aria-label={t("assistant.send")} disabled={!ready}>
              <ArrowUpIcon />
            </Button>
          )}
        </div>
      </div>
      <p className="mt-2 text-center text-[0.6875rem] leading-4 text-balance text-muted-foreground">{t("assistant.disclaimer")}</p>
    </form>
  );
}
