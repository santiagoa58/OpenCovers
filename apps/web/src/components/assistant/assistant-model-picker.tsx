import { useId } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { useT, type MessageKey } from "@/i18n";
import type { AssistantCatalogModel } from "@/lib/assistant-api";

// A word on what each offered model is for, beside its name in the list. A model the app has no line for is shown by its name alone.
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
  if (failed) return (
    <div role="status" className={cn("flex min-w-0 items-center gap-1 text-xs text-muted-foreground", className)}>
      <span className="min-w-0 truncate">{t("assistant.model.failed")}</span>
      <Button type="button" size="sm" variant="ghost" className="shrink-0" onClick={onRetry}>{t("common.tryAgain")}</Button>
    </div>
  );
  // In the message box, where a chat keeps it: a quiet pill that names the model, and the system's own list on a tap.
  return (
    <div className={cn("flex h-9 max-w-full min-w-0 items-center rounded-full text-muted-foreground transition-colors hover:bg-accent has-[select:focus-visible]:ring-[3px] has-[select:focus-visible]:ring-ring/50 has-[select:disabled]:opacity-50", className)}>
      <label htmlFor={id} className="sr-only">{t("assistant.model.label")}</label>
      <NativeSelect id={id} size="sm" variant="bare" value={model?.id ?? ""} disabled={disabled || models.length === 0} onChange={(event) => onChange(event.target.value)}>
        {!model && <option value="">{t(models.length ? "assistant.model.documentNeeded" : "assistant.model.none")}</option>}
        {models.map((entry) => {
          // The one in use shows by its name alone, so the pill stays short; the word helps when choosing another.
          const hint = entry.id === model?.id ? undefined : HINTS[entry.id];
          return <option key={entry.id} value={entry.id} disabled={needsDocuments && !entry.documents}>{hint ? `${entry.name} · ${t(hint)}` : entry.name}</option>;
        })}
      </NativeSelect>
    </div>
  );
}
