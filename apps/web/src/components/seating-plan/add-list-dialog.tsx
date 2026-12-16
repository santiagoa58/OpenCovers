import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PaperclipIcon, XIcon } from "lucide-react";
import { readAttachment, useAssistantDraft } from "@/components/assistant/assistant-draft";
import { FieldMessage, StickyFooter } from "@/components/form-parts";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n";
import { api } from "@/lib/api";
import { getAssistantCatalog } from "@/lib/assistant-api";
import { attachmentAccept } from "@/lib/assistant-files";
import { errorMessage } from "@/lib/error-message";
import type { GuestList } from "@/lib/guest-list";
import { useAssistantStore } from "@/stores/assistant-store";

/** A list of parties as a photo, a file or pasted text. The assistant's model reads it; a person checks what it read. */
export function AddListDialog({
  venueId,
  onRead,
  onAddByHand,
  onClose,
}: {
  venueId: string;
  onRead: (list: GuestList) => void;
  onAddByHand: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const draft = useAssistantDraft();
  const chosen = useAssistantStore((state) => state.model);
  const catalog = useQuery({
    queryKey: ["assistant-models", venueId],
    queryFn: () => getAssistantCatalog(venueId),
    staleTime: 30_000,
    retry: false,
  });
  const [failure, setFailure] = useState<unknown>(null);
  const [reading, setReading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const models = catalog.data?.models ?? [];
  const model = models.find((entry) => entry.id === chosen) ?? models.find((entry) => entry.id === catalog.data?.defaultModel) ?? models[0];
  const maxBytes = catalog.data?.maxAttachmentBytes ?? 0;
  const ready = !reading && !draft.reading && (draft.attachments.length > 0 || draft.text.trim() !== "");
  const byHand = (
    <Button type="button" size="sm" variant="outline" className="min-h-11 sm:min-h-8" onClick={onAddByHand}>
      {t("seating.list.byHand")}
    </Button>
  );

  async function read(event: React.FormEvent) {
    event.preventDefault();
    if (!ready) return;
    setReading(true);
    setFailure(null);
    const abort = new AbortController();
    request.current = abort;
    try {
      const files = draft.attachments.map(({ part }) => part);
      // Pasted words travel as a text file, so the model is told where they begin and end.
      if (draft.text.trim()) files.push((await readAttachment(new File([draft.text], "list.txt"), "text/plain")).part); // i18n-ok
      const list = await api.readGuestList(venueId, { model: model?.id, files }, abort.signal);
      // Closed meanwhile: the person went on to something else.
      if (!abort.signal.aborted) onRead(list);
    } catch (error) {
      if (!abort.signal.aborted) setFailure(error);
    } finally {
      if (!abort.signal.aborted) setReading(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="gap-5 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("seating.list.add")}</DialogTitle>
          <DialogDescription>{t("seating.list.description")}</DialogDescription>
        </DialogHeader>
        {catalog.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : catalog.isError ? (
          <InlineAlert tone="info" title={t("seating.list.needsAssistant")} action={byHand}>
            {errorMessage(catalog.error, t("assistant.statusFailed"))}
          </InlineAlert>
        ) : (
          <form noValidate onSubmit={(event) => void read(event)} className="space-y-4">
            <div className="space-y-2">
              <input
                ref={fileInput}
                type="file"
                multiple
                hidden
                data-testid="list-files"
                accept={attachmentAccept(model?.documents ?? false)}
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = "";
                  setFailure(null);
                  void draft.add(files, maxBytes, model?.documents ?? false);
                }}
              />
              {draft.attachments.length > 0 && (
                <ul aria-label={t("assistant.attachment.attached")} className="divide-y rounded-xl border">
                  {draft.attachments.map(({ id: file, part }) => (
                    <li key={file} className="flex items-center justify-between gap-2 pl-3.5 text-sm">
                      <span className="min-w-0 break-all">{part.filename}</span>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={reading}
                        aria-label={t("assistant.attachment.remove", { name: part.filename ?? "" })}
                        onClick={() => draft.remove(file)}
                      >
                        <XIcon />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <Button type="button" variant="outline" disabled={reading || draft.reading} onClick={() => fileInput.current?.click()}>
                <PaperclipIcon aria-hidden="true" />
                {t("seating.list.file")}
              </Button>
              {draft.error && <FieldMessage>{draft.error}</FieldMessage>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-text`}>{t("seating.list.paste")}</Label>
              <Textarea
                id={`${id}-text`}
                rows={5}
                className="max-h-64"
                disabled={reading}
                value={draft.text}
                onChange={(event) => draft.setText(event.target.value)}
              />
            </div>
            <p className="text-sm text-muted-foreground">{t("seating.list.privacy")}</p>
            {failure != null && (
              <InlineAlert reveal={failure} title={t("seating.list.failed")} action={byHand}>
                {errorMessage(failure, t("seating.list.failedReason"))}
              </InlineAlert>
            )}
            <StickyFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={!ready}>
                {reading ? t("seating.list.reading") : failure != null ? t("common.tryAgain") : t("seating.list.read")}
              </Button>
            </StickyFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
