import type { MessageKey, Translate } from "@/i18n";

/** The text of a form dialog's submit button: "Saving…" while it works, otherwise what it will do. */
export function submitLabel(t: Translate, state: { isSubmitting: boolean; editing: boolean }, addLabel: MessageKey): string {
  if (state.isSubmitting) return t("common.saving");
  return state.editing ? t("setup.form.saveChanges") : t(addLabel);
}
