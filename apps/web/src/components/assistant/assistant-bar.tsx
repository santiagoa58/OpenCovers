import type { CSSProperties } from "react";
import { ChevronUpIcon, LoaderCircleIcon, SparklesIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { usePlanBarClearance } from "./use-plan-bar-clearance";

/**
 * The assistant put away: a bar above the bottom navigation that says it is there and whether it is answering, and
 * brings the chat back when tapped. The screen behind it is in use, so it is as small as it can be and sits above
 * the seating plan's bar when there is one.
 */
export function AssistantBar({
  working,
  waiting,
  onExpand,
  onClose,
}: {
  working: boolean;
  /** How many changes wait for the person to decide. */
  waiting: number;
  onExpand: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const aboveSeatingBar = usePlanBarClearance(true);
  let state = t("assistant.collapsed.idle");
  if (waiting > 0) state = t("assistant.pendingCount", { count: waiting });
  if (working) state = t("assistant.collapsed.answering");
  return (
    <div
      data-testid="assistant-bar"
      style={{ "--seating-bar": `${aboveSeatingBar}px` } as CSSProperties}
      className="fixed inset-x-3 bottom-[max(calc(4.75rem+env(safe-area-inset-bottom)),calc(var(--seating-bar)+0.5rem))] z-40 flex animate-enter items-center rounded-2xl border bg-background/95 shadow-lg backdrop-blur sm:right-4 sm:left-auto sm:w-96 lg:bottom-[max(1rem,calc(var(--seating-bar)+0.5rem))] print:hidden"
    >
      <button
        type="button"
        onClick={onExpand}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-2.5 rounded-2xl py-2 pr-1 pl-3 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          {working ? <LoaderCircleIcon className="size-4 animate-spin" /> : <SparklesIcon className="size-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{t("assistant.title")}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {state}
          </span>
        </span>
        <span className="sr-only">{t("assistant.expand")}</span>
        <ChevronUpIcon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
      </button>
      <Button variant="ghost" size="icon" aria-label={t("assistant.close")} onClick={onClose}>
        <XIcon className="size-5" />
      </Button>
    </div>
  );
}
