import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { useT, type Translate } from "@/i18n";
import { ATTACHMENT_REFUSED, chatErrorCode, FILE_KEPT } from "@/lib/assistant-api";
import { apiErrorText } from "@/lib/error-message";

/** The words for the code a failed chat carries; a failure with no code, or one the app has no words for, gets the fallback. */
function chatErrorText(error: Error, fallback: string): string {
  const code = chatErrorCode(error);
  return (code && apiErrorText(code)) || fallback;
}

/** What is said of files that could not be read: the file by name when it is the only one. */
function unreadWords(error: Error, unreadFiles: string[], t: Translate): string {
  const code = chatErrorCode(error);
  if (code === ATTACHMENT_REFUSED) return t("assistant.error.attachment");
  if (code === FILE_KEPT) return chatErrorText(error, t("assistant.error.generic"));
  if (unreadFiles.length === 1 && unreadFiles[0]) return t("assistant.error.fileUnreadable", { name: unreadFiles[0] });
  return t("assistant.error.filesUnreadable");
}

/** Why the last message failed. A failure of the files has no button: sending the same file again would end the same way. */
export function ThreadError({ error, unreadFiles, onRetry }: { error: Error; unreadFiles: string[] | null; onRetry: () => void }) {
  const t = useT();
  if (unreadFiles !== null) return <InlineAlert>{unreadWords(error, unreadFiles, t)}</InlineAlert>;
  return (
    <InlineAlert
      action={
        <Button variant="outline" size="sm" onClick={onRetry}>
          {t("common.tryAgain")}
        </Button>
      }
    >
      {chatErrorText(error, t("assistant.error.generic"))}
    </InlineAlert>
  );
}
