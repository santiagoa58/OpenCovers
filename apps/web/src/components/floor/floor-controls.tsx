import { ArmchairIcon, CalendarSearchIcon, ClockPlusIcon, EllipsisIcon, PlusIcon, PrinterIcon, RadioIcon, UserRoundCheckIcon, UsersIcon } from "lucide-react";
import { DayNav } from "@/components/day-nav";
import { LayoutBar } from "@/components/layouts/layout-bar";
import { canEditSetup, useNavigation } from "@/components/layout/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { PlanSeatingButton } from "@/components/seating-plan/plan-entry";
import { TimeField } from "@/components/time-field";
import { hoursOn } from "@/components/time-field-options";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useServices } from "@/hooks/use-services";
import { useT } from "@/i18n";
import type { FloorMoment } from "@/lib/url-state";
import { useTimeDisplay } from "@/lib/time-format";
import type { FloorData } from "./use-floor-data";
import type { FloorDialogs } from "./use-floor-dialogs";

/** The title of the floor and what can be started from it: a reservation, a walk-in, a seating plan, printing. */
export function FloorHeader({ date, dialogs }: { date: string; dialogs: FloorDialogs }) {
  const t = useT();
  const nav = useNavigation();
  return (
    <PageHeader
      title={t("floor.title")}
      inline
      actions={
        <>
          {/* Below lg the + in the bottom bar offers these two. */}
          <Button className="max-lg:hidden" onClick={() => dialogs.book(null)}>
            <PlusIcon className="size-4" />
            {t("floor.plan.addReservation")}
          </Button>
          <Button variant="outline" className="max-lg:hidden" onClick={() => dialogs.setWalkIn({ open: true, table: null })}>
            <UserRoundCheckIcon className="size-4" />
            {t("floor.plan.walkInNow")}
          </Button>
          <PlanSeatingButton date={date} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label={t("floor.more")}>
                <EllipsisIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-52">
              <DropdownMenuItem onSelect={() => dialogs.setPrintOpen(true)}>
                <PrinterIcon />
                {t("preshift.print")}
              </DropdownMenuItem>
              {/* Below lg the + in the bottom bar offers these two; a wide screen has no bar, so they are here. */}
              {nav?.openFreeTimes && (
                <DropdownMenuItem className="max-lg:hidden" onSelect={() => nav.openFreeTimes?.({ date })}>
                  <CalendarSearchIcon />
                  {t("layout.add.freeTimes")}
                </DropdownMenuItem>
              )}
              {nav && canEditSetup(nav.role) && (
                <DropdownMenuItem onSelect={() => nav.goTo("setup", "tables")}>
                  <ArmchairIcon />
                  {t("floor.editTables")}
                </DropdownMenuItem>
              )}
              {canEditSetup(nav?.role) && (
                <DropdownMenuItem className="max-lg:hidden" onSelect={() => dialogs.setAddingHours(true)}>
                  <ClockPlusIcon />
                  {t("layout.hours.add")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    />
  );
}

/** The room follows the clock: said with a pulsing dot, the time only for screen readers. */
function LiveBadge({ time }: { time: string }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  return (
    <span
      role="status"
      className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md bg-success-soft px-3 text-sm font-medium text-success"
    >
      <span aria-hidden="true" className="relative flex size-2">
        <span className="absolute inline-flex size-full rounded-full bg-success opacity-60 animate-live" />
        <span className="relative inline-flex size-2 rounded-full bg-success" />
      </span>
      <span data-testid="floor-selected-time">
        {t("floor.live")}
        <span className="sr-only"> · {displayTime(time)}</span>
      </span>
    </span>
  );
}

/** The moment the floor shows, the people seated then, and the floor layout on. */
export function FloorFilterBar({ venueId, moment, floor }: { venueId: string; moment: FloorMoment; floor: FloorData }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const { date, time, live } = moment;
  const services = useServices(venueId).data?.services;
  return (
    <div className="mt-4 flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" data-testid="floor-filter-bar">
      <DayNav date={date} onChange={moment.setDate} showToday={false} venueId={venueId} />
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <TimeField label={t("floor.mapTime")} value={time} onChange={moment.setTime} step={15} hours={hoursOn(services, date)} className="w-auto shrink-0 bg-background" />
        {live ? (
          <LiveBadge time={time} />
        ) : (
          <Button variant="outline" className="shrink-0 px-3" onClick={moment.goLive}>
            <RadioIcon className="size-4" />
            {t("floor.now")}
          </Button>
        )}
        {/* On a phone the count sits beside the clock, so the colour key under it fits one line. */}
        {floor.bookingTables.length > 0 && (
          <span data-testid="floor-covers" className="ml-auto inline-flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground tabular-nums sm:hidden">
            <UsersIcon className="size-4 shrink-0" aria-hidden="true" />
            <span aria-hidden="true" className="truncate">{t("floor.seatedShort", { count: floor.seatedCovers })}</span>
            <span className="sr-only">{t("floor.seatedCovers", { count: floor.seatedCovers })}</span>
          </span>
        )}
      </div>
      {!live && (
        <p className="text-sm text-muted-foreground sm:ml-1">
          <span data-testid="floor-selected-time" className="font-medium text-foreground tabular-nums">
            {t("floor.timeline.selected", { time: displayTime(time) })}
          </span>
          {" · "}
          {t("floor.snapshotHint")}
        </p>
      )}
      {floor.layouts.data && <LayoutBar venueId={venueId} view={floor.layouts.data} at={floor.shownAt} />}
    </div>
  );
}
