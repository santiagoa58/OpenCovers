import { useId } from "react";
import { Button } from "@/components/ui/button";
import { useT, type MessageKey } from "@/i18n";
import type { AssistantCatalogModel } from "@/lib/assistant-api";

// One line on what each offered model is for. A model the app has no line for is shown by its name alone.
const HINTS: Record<string, MessageKey> = {
  "openai/gpt-6.1-terra": "assistant.model.hint.balanced",
  "openai/gpt-6-luna": "assistant.model.hint.quick",
  "openai/gpt-6.2-sol": "assistant.model.hint.thorough",
};

export function AssistantModelPicker({ models, model, disabled, failed, needsPdf, onChange, onRetry }: {
  models: AssistantCatalogModel[];
  model: AssistantCatalogModel | undefined;
  disabled: boolean;
  failed: boolean;
  needsPdf: boolean;
  onChange: (id: string) => void;
  onRetry: () => void;
}) {
  const t = useT();
  const id = useId();
  const hint = model ? HINTS[model.id] : undefined;
  if (failed) return (
    <div role="status" className="flex items-center justify-between gap-2 border-b px-3 py-1.5 text-xs">
      <span>{t("assistant.model.failed")}</span>
      <Button type="button" size="sm" variant="ghost" onClick={onRetry}>{t("common.tryAgain")}</Button>
    </div>
  );
  return (
    <div className="border-b px-3 py-2 text-xs">
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="shrink-0 font-medium">{t("assistant.model.label")}</label>
        <select id={id} value={model?.id ?? ""} disabled={disabled || models.length === 0} onChange={(event) => onChange(event.target.value)}
          className="h-9 min-w-0 flex-1 truncate rounded-md border bg-card px-2 text-sm disabled:opacity-70">
          {!model && <option value="">{t(models.length ? "assistant.model.pdfNeeded" : "assistant.model.none")}</option>}
          {models.map((entry) => <option key={entry.id} value={entry.id} disabled={needsPdf && !entry.pdf}>{entry.name}</option>)}
        </select>
      </div>
      {hint && <p className="mt-1 text-right text-muted-foreground">{t(hint)}</p>}
    </div>
  );
}
