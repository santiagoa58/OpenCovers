import { cn } from "cn";
import { useId, useRef } from "react";
import { PaperclipIcon, XIcon } from "lucide-react";
import { FieldMessage, StickyFooter } from "@/components/form-parts";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useArrival } from "@/components/ui/use-arrival";
import { Textarea } from "@/components/ui/textarea";
import { useT, type Translate } from "@/i18n";
import { attachmentAccept } from "@/lib/assistant-files";
import { errorMessage } from "@/lib/error-message";
import type { GuestList } from "@/lib/guest-list";
import { useReadList, type ReadList } from "./use-read-list";

/** The files given to the assistant, and the way to add more. */
function ListFiles({ list }: { list: ReadList }) {
  const t = useT();
  const fileInput = useRef<HTMLInputElement>(null);
  const { draft, model, maxBytes, reading, setFailure } = list;
  return (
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
  );
}

/** The label of the button that sends the list to be read. */
function readLabel(list: ReadList, t: Translate): string {
  if (list.reading) return t("seating.list.reading");
  return list.failure != null ? t("common.tryAgain") : t("seating.list.read");
}

/** The form that gives the assistant a list to read, as files or pasted words. */
function ListForm({ list, byHand, onClose, className }: { list: ReadList; byHand: React.ReactNode; onClose: () => void; className?: string }) {
  const t = useT();
  const id = useId();
  const { draft, failure, reading, busy, nothingGiven, read } = list;
  return (
    <form noValidate onSubmit={(event) => void read(event)} className={cn("space-y-4", className)}>
      <ListFiles list={list} />
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-text`}>{t("seating.list.paste")}</Label>
        <Textarea
          id={`${id}-text`}
          rows={5}
          className="max-h-64"
          disabled={reading}
          aria-invalid={nothingGiven || undefined}
          aria-describedby={nothingGiven ? `${id}-text-error` : undefined}
          value={draft.text}
          onChange={(event) => draft.setText(event.target.value)}
        />
        {nothingGiven && <FieldMessage id={`${id}-text-error`}>{t("seating.list.nothing")}</FieldMessage>}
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
        <Button type="submit" disabled={busy}>
          {readLabel(list, t)}
        </Button>
      </StickyFooter>
    </form>
  );
}

/** The form once the assistant is known to be there; until then a placeholder, and when it is not, the way by hand. */
function ListBody({ list, byHand, onClose }: { list: ReadList; byHand: React.ReactNode; onClose: () => void }) {
  const t = useT();
  const { catalog } = list;
  const arrival = useArrival(catalog.isPending);
  if (catalog.isPending) return <Skeleton className="h-40 w-full" />;
  if (catalog.isError) {
    return (
      <InlineAlert tone="info" title={t("seating.list.needsAssistant")} action={byHand} className={arrival}>
        {errorMessage(catalog.error, t("assistant.statusFailed"))}
      </InlineAlert>
    );
  }
  return <ListForm list={list} byHand={byHand} onClose={onClose} className={arrival} />;
}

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
  const list = useReadList(venueId, onRead);
  const byHand = (
    <Button type="button" size="sm" variant="outline" className="min-h-11 sm:min-h-8" onClick={onAddByHand}>
      {t("seating.list.byHand")}
    </Button>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="gap-5 sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("seating.list.add")}</DialogTitle>
          <DialogDescription>{t("seating.list.description")}</DialogDescription>
        </DialogHeader>
        <ListBody list={list} byHand={byHand} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}
