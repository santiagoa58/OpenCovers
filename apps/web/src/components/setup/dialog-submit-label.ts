import type { MessageKey, Translate } from "@/i18n";

/** The text of a form dialog's submit button: what it will do. The button itself says "Saving…" while it works. */
export function submitLabel(t: Translate, editing: boolean, addLabel: MessageKey): string {
  return editing ? t("setup.form.saveChanges") : t(addLabel);
}
