import type { Ref } from "react";
import { LoaderCircleIcon, TriangleAlertIcon, Undo2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT, type Translate } from "@/i18n";
import { SaveBar } from "./form-parts";
import type { SaveFailure } from "./floor-arrange-status";
import type { SaveProgress } from "./floor-save";

function statusClass(failure: SaveFailure | null, count: number): string {
  if (failure) return "flex min-w-0 items-start gap-2 text-sm text-destructive";
  if (count > 0) return "flex min-w-0 items-center gap-2 text-sm font-medium";
  return "min-w-0 text-sm text-muted-foreground";
}

function StatusMark({ failure, count }: { failure: SaveFailure | null; count: number }) {
  if (failure) return <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />;
  return count > 0 ? <span className="size-2 shrink-0 rounded-full bg-warning" /> : null;
}

function saveLabel(t: Translate, saving: SaveProgress | null, failure: SaveFailure | null): string {
  if (saving) return t("floor.arrange.saving", { done: Math.min(saving.done + 1, saving.total), total: saving.total });
  return failure ? t("floor.arrange.retry") : t("floor.arrange.save");
}

/** Under the plan while arranging: what is not saved, and Undo, Cancel and Save. */
export function FloorArrangeBar({ barRef, status, failure, count, saving, canUndo, onUndo, onCancel, onSave }: {
  barRef: Ref<HTMLDivElement>;
  status: string;
  failure: SaveFailure | null;
  count: number;
  saving: SaveProgress | null;
  canUndo: boolean;
  onUndo: () => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  const t = useT();
  return (
    <SaveBar>
      <div ref={barRef} data-testid="floor-arrange-bar" className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <p aria-hidden="true" className={statusClass(failure, count)}>
          <StatusMark failure={failure} count={count} />
          <span>{status}</span>
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("floor.arrange.undo")}
            title={t("floor.arrange.undo")}
            disabled={saving !== null || !canUndo}
            onClick={onUndo}
          >
            <Undo2Icon aria-hidden="true" />
          </Button>
          <Button type="button" variant="outline" className="flex-1 sm:flex-none" disabled={saving !== null} onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button type="button" className="flex-1 sm:flex-none" disabled={saving !== null || count === 0} onClick={onSave}>
            {saving && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
            {saveLabel(t, saving, failure)}
          </Button>
        </div>
      </div>
    </SaveBar>
  );
}
