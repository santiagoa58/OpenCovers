import { ChevronRightIcon } from "lucide-react";
import { Pill } from "@/components/pill";
import { useT } from "@/i18n";
import { openPlan, usePlanning } from "./open-plan";

/**
 * A booked party without a table, saved that way on purpose or left so by a change. It is work for later, not an
 * error, so it is told in amber, and it leads to the seating plan of its day, where every way to seat it is offered.
 */
export function NeedsTablePill({ date, name }: { date: string; name: string }) {
  const t = useT();
  const planning = usePlanning(date);
  if (!planning) return <Pill tone="warning" className="px-2 py-0.5">{t("seating.needsTable")}</Pill>;
  return (
    <button
      type="button"
      aria-label={t("seating.needsTableNamed", { name })}
      onClick={() => openPlan(date)}
      className="relative z-[1] inline-flex min-h-11 items-center gap-1 rounded-lg border border-warning/50 bg-warning-soft px-2.5 text-left text-xs font-semibold text-warning press outline-none hover:border-warning focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:min-h-8"
    >
      {t("seating.needsTable")}
      <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0" />
    </button>
  );
}
