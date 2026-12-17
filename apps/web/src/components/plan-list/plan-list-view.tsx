import { useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { AppLink } from "@/components/ui/app-link";
import { AsyncContent } from "@/components/async-content";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { PlanIcon } from "@/components/layout/nav-items";
import { Pill } from "@/components/pill";
import { ReservedDayField } from "@/components/reserved-day-field";
import { openPlan } from "@/components/seating-plan/open-plan";
import { Button } from "@/components/ui/button";
import { readableDate } from "@/components/ui/date-words";
import { Skeleton } from "@/components/ui/skeleton";
import { useDaysToPlan } from "@/hooks/use-days-to-plan";
import { useT } from "@/i18n";
import { todayIso } from "@/lib/date";
import { hrefWith } from "@/lib/url-state";
import type { DayToPlan } from "./days-to-plan";

/** One day to plan: its date, what is booked, and what still needs doing. Tapping it opens its plan. */
function DayRow({ day }: { day: DayToPlan }) {
  const t = useT();
  const when = readableDate(day.date, { today: t("common.today"), tomorrow: t("common.tomorrow"), yesterday: t("common.yesterday") });
  return (
    <li>
      <AppLink
        href={hrefWith({ plan: day.date })}
        onNavigate={() => openPlan(day.date)}
        className="flex min-h-14 w-full items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left outline-none press-soft hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="min-w-0 flex-1 space-y-1">
          <span className="block font-semibold first-letter:uppercase">{when}</span>
          <span className="block text-sm text-muted-foreground">
            {t("plans.reservations", { count: day.reservations })} · {t("common.guests", { count: day.guests })}
          </span>
          {(day.withoutTable > 0 || day.unsaved > 0) && (
            <span className="flex flex-wrap gap-1.5 pt-0.5">
              {day.withoutTable > 0 && <Pill tone="warning">{t("plans.withoutTable", { count: day.withoutTable })}</Pill>}
              {day.unsaved > 0 && <Pill tone="info">{t("plans.unsaved", { count: day.unsaved })}</Pill>}
            </span>
          )}
        </span>
        <ChevronRightIcon aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
      </AppLink>
    </li>
  );
}

/** The one clear way to plan a day that is not in the list: pick it, and open its plan. */
function AnotherDay({ venueId }: { venueId: string }) {
  const t = useT();
  const today = todayIso();
  const [date, setDate] = useState(today);
  const over = date < today;
  return (
    <section aria-labelledby="plans-another" className="space-y-2 rounded-xl border bg-card p-4">
      <h2 id="plans-another" className="text-sm font-semibold">
        {t("plans.another")}
      </h2>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <ReservedDayField venueId={venueId} value={date} onChange={setDate} label={t("plans.anotherDate")} className="flex-1 bg-background sm:w-[15rem] sm:flex-none" />
        <Button disabled={over} onClick={() => openPlan(date)}>
          <PlanIcon aria-hidden="true" />
          {t("plans.open")}
        </Button>
      </div>
      {over && <p className="text-sm text-muted-foreground">{t("plans.pastDay")}</p>}
    </section>
  );
}

/** The Plan screen when no day is open: the days from today on that have something to seat. */
export function PlanListView({ venueId }: { venueId: string }) {
  const t = useT();
  const { days, query } = useDaysToPlan(venueId);
  return (
    <div className="space-y-6">
      <PageHeader title={t("plans.title")} description={t("plans.intro")} />
      <AnotherDay venueId={venueId} />
      <AsyncContent
        loading={query.isPending}
        error={query.data ? null : query.error}
        retrying={query.isRefetching}
        onRetry={() => void query.refetch()}
        what={t("plans.loadWhat")}
        empty={days.length === 0}
        emptyContent={<EmptyState icon={PlanIcon} title={t("plans.empty.title")} description={t("plans.empty.description")} />}
        loadingContent={
          <div className="space-y-2">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        }
      >
        <ul aria-label={t("plans.list")} className="space-y-2">
          {days.map((day) => (
            <DayRow key={day.date} day={day} />
          ))}
        </ul>
      </AsyncContent>
    </div>
  );
}
