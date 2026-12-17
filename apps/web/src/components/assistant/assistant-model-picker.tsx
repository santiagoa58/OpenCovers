import { useId } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { useT, type MessageKey } from "@/i18n";
import type { AssistantCatalogModel } from "@/lib/assistant-api";

// One line on what each offered model is for. A model the app has no line for is shown by its name alone.
const HINTS: Record<string, MessageKey> = {
  "openai/gpt-6.1-terra": "assistant.model.hint.balanced",
  "openai/gpt-6-luna": "assistant.model.hint.quick",
  "openai/gpt-6.2-sol": "assistant.model.hint.thorough",
};

export function AssistantModelPicker({ models, model, disabled, failed, needsDocuments, onChange, onRetry, className }: {
  models: AssistantCatalogModel[];
  model: AssistantCatalogModel | undefined;
  disabled: boolean;
  failed: boolean;
  /** The conversation holds a file that is not an image, so only a model that reads documents can go on with it. */
  needsDocuments: boolean;
  onChange: (id: string) => void;
  onRetry: () => void;
  className?: string;
}) {
  const t = useT();
  const id = useId();
  // The first of the list is the one the app recommends: left as it is, there is nothing to explain, and the chat keeps the room.
  const hint = model && model.id !== models[0]?.id ? HINTS[model.id] : undefined;
  if (failed) return (
    <div role="status" className={cn("flex items-center justify-between gap-2 border-b px-3 py-1.5 text-xs", className)}>
      <span>{t("assistant.model.failed")}</span>
      <Button type="button" size="sm" variant="ghost" onClick={onRetry}>{t("common.tryAgain")}</Button>
    </div>
  );
  return (
    <div className={cn("border-b px-3 py-1.5 text-xs", className)}>
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="shrink-0 font-medium">{t("assistant.model.label")}</label>
        <NativeSelect id={id} size="sm" className="flex-1" value={model?.id ?? ""} disabled={disabled || models.length === 0} onChange={(event) => onChange(event.target.value)}>
          {!model && <option value="">{t(models.length ? "assistant.model.documentNeeded" : "assistant.model.none")}</option>}
          {models.map((entry) => <option key={entry.id} value={entry.id} disabled={needsDocuments && !entry.documents}>{entry.name}</option>)}
        </NativeSelect>
      </div>
      {hint && <p className="mt-1 text-right text-muted-foreground">{t(hint)}</p>}
    </div>
  );
}
