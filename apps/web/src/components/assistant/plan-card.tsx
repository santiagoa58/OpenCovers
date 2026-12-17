import { ClipboardListIcon } from "lucide-react";
import { Pill } from "@/components/pill";
import { unsavedChanges } from "@/components/plan-list/days-to-plan";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { longDate, todayIso } from "@/lib/date";
import { setUrlParams } from "@/lib/url-state";
import { useAssistantStore } from "@/stores/assistant-store";
import { planKey, useSeatingStore } from "@/stores/seating-store";
import { useAssistantSession } from "./session";
import { useBeside } from "./use-beside";

/**
 * A seating plan the conversation worked on, as it stands on this device now, and the way back to it. It stays in the
 * chat for as long as the chat does, so the work is found again after a reload or another day's errands.
 */
export function PlanCard({ date }: { date: string }) {
  const t = useT();
  const beside = useBeside();
  const { venueId } = useAssistantSession();
  const entry = useSeatingStore((state) => state.entries[planKey(venueId, date)]);
  const setCollapsed = useAssistantStore((state) => state.setCollapsed);
  const unsaved = entry ? unsavedChanges(entry) : 0;
  const open = () => {
    setUrlParams({ plan: date });
    // On a phone the chat covers the plan: it is put away and goes on.
    if (!beside) setCollapsed(true);
  };
  return (
    <div data-testid="plan-card" className="flex items-center gap-3 rounded-xl border bg-card p-3 group-[]/fresh:animate-enter">
      <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
        <ClipboardListIcon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{t("assistant.plan.title", { date: longDate(date) })}</p>
        {unsaved > 0 ? (
          <p className="pt-1">
            <Pill tone="info">{t("plans.unsaved", { count: unsaved })}</Pill>
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">{t("assistant.plan.nothingUnsaved")}</p>
        )}
      </div>
      {date >= todayIso() && (
        <Button variant="outline" size="sm" className="min-h-11 shrink-0 sm:min-h-8" onClick={open}>
          {t("assistant.plan.open")}
        </Button>
      )}
    </div>
  );
}
