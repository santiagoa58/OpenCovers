import { ChevronDownIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useT, type MessageKey } from "@/i18n";
import type { AssistantCatalogModel } from "@/lib/assistant-api";

// One line on what each offered model is for, under its name in the list. A model the app has no line for is shown by its name alone.
const HINTS: Record<string, MessageKey> = {
  "openai/gpt-6.1-terra": "assistant.model.hint.balanced",
  "openai/gpt-6-luna": "assistant.model.hint.quick",
  "openai/gpt-6.2-sol": "assistant.model.hint.thorough",
};

/** A model of the list: its name, and under it what it is for. */
function ModelItem({ entry, disabled }: { entry: AssistantCatalogModel; disabled: boolean }) {
  const t = useT();
  const hint = HINTS[entry.id];
  return (
    <DropdownMenuRadioItem value={entry.id} disabled={disabled} className="items-start py-2">
      <span className="min-w-0">
        <span className="block font-medium">{entry.name}</span>
        {hint && <span className="block text-xs text-muted-foreground">{t(hint)}</span>}
      </span>
    </DropdownMenuRadioItem>
  );
}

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
  if (failed) return (
    <div role="status" className={cn("flex min-w-0 items-center gap-1 text-xs text-muted-foreground", className)}>
      <span className="min-w-0 truncate">{t("assistant.model.failed")}</span>
      <Button type="button" size="sm" variant="ghost" className="shrink-0" onClick={onRetry}>{t("common.tryAgain")}</Button>
    </div>
  );
  const shown = model?.name ?? t(models.length ? "assistant.model.documentNeeded" : "assistant.model.none");
  // In the message box, where a chat keeps it: a quiet button that names the model, and a menu that says what each is for.
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" disabled={disabled || models.length === 0}
          className={cn("h-9 max-w-full min-w-0 gap-1 rounded-full px-3 font-normal text-muted-foreground", className)}>
          <span className="sr-only">{t("assistant.model.label")}: </span>
          <span className="min-w-0 truncate">{shown}</span>
          <ChevronDownIcon aria-hidden="true" className="size-3.5 shrink-0 opacity-70" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-64">
        <DropdownMenuRadioGroup value={model?.id ?? ""} onValueChange={onChange}>
          {models.map((entry) => <ModelItem key={entry.id} entry={entry} disabled={needsDocuments && !entry.documents} />)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
