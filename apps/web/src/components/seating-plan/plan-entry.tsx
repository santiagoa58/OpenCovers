import { useState } from "react";
import { ArrowRightLeftIcon, PencilLineIcon } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { countChanges } from "@/lib/seating-draft";
import { planKey, useSeatingStore } from "@/stores/seating-store";
import { openPlan, usePlanning } from "./open-plan";
import { usePlan } from "./use-plan";

// Kept for the assistant and the layouts, which still open the worksheet from here.
export { openPlan } from "./open-plan";

/** The way into the worksheet of the day on screen. */
export function PlanSeatingButton({ date, className }: { date: string; className?: string }) {
  const t = useT();
  if (!usePlanning(date)) return null;
  return (
    <Button variant="outline" className={className} onClick={() => openPlan(date)}>
      <ArrowRightLeftIcon aria-hidden="true" />
      {t("seating.open")}
    </Button>
  );
}

/** Said on the floor and in the agenda while this device holds a plan for the day that was never applied. */
export function UnfinishedPlanBanner({ venueId, date }: { venueId: string; date: string }) {
  const entry = useSeatingStore((state) => state.entries[planKey(venueId, date)]);
  const planning = usePlanning(date);
  if (!planning || !entry || (countChanges(entry.plan) === 0 && !entry.sent)) return null;
  return <UnfinishedPlan venueId={venueId} date={date} />;
}

function UnfinishedPlan({ venueId, date }: { venueId: string; date: string }) {
  const t = useT();
  const { key, entry, fresh, waiting, conflicts } = usePlan(venueId, date);
  const discard = useSeatingStore((state) => state.discard);
  const [asking, setAsking] = useState(false);
  // A plan that was sent and not answered is shown even when it holds one change or none here.
  const changes = Math.max(countChanges(entry.plan), 1);
  return (
    <section
      aria-label={t("seating.title")}
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-info/40 bg-info-soft px-3.5 py-2.5 text-sm"
    >
      <p className="inline-flex min-w-0 flex-wrap items-center gap-x-2">
        <PencilLineIcon aria-hidden="true" className="size-4 shrink-0 text-info" />
        <span className="font-semibold">{t("seating.banner", { count: changes })}</span>
        {fresh && waiting + conflicts > 0 && <span className="text-muted-foreground">{t("seating.toSettle", { count: waiting + conflicts })}</span>}
      </p>
      <span className="flex gap-2">
        <Button size="sm" variant="ghost" className="min-h-11 sm:min-h-8" onClick={() => setAsking(true)}>
          {t("seating.banner.discard")}
        </Button>
        <Button size="sm" className="min-h-11 sm:min-h-8" onClick={() => openPlan(date)}>
          {t("seating.banner.continue")}
        </Button>
      </span>
      <ConfirmDialog
        open={asking}
        title={t("seating.discard.title", { count: changes })}
        description={t("seating.discard.description")}
        confirmLabel={t("seating.discard")}
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          discard(key);
        }}
      />
    </section>
  );
}
