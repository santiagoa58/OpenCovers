import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon, GaugeIcon, UsersIcon } from "lucide-react";
import { cn } from "cn";
import { EmptyState } from "@/components/empty-state";
import { LoadError } from "@/components/load-error";
import { canEditSetup, useNavigation } from "@/components/layout/navigation";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { usePacing } from "@/hooks/use-pacing";
import type { PacingService, PacingSlot } from "@/lib/api";
import { useT } from "@/i18n";
import { useTimeDisplay } from "@/lib/time-format";
import {
  HIGH_FROM,
  MEDIUM_FROM,
  pacingLevel,
  pacingRatio,
  pacingSlotAtTime,
  peakSlot,
  type PacingLevel,
} from "@/lib/pacing";

const LEVEL: Record<PacingLevel, { bar: string; text: string; swatch: string }> = {
  empty: { bar: "bg-muted", text: "text-muted-foreground", swatch: "bg-muted" },
  low: { bar: "bg-success", text: "text-success", swatch: "bg-success" },
  medium: { bar: "bg-warning", text: "text-warning", swatch: "bg-warning" },
  high: { bar: "bg-destructive", text: "text-destructive", swatch: "bg-destructive" },
};

export function PacingView({
  venueId,
  date,
  time,
  onSelectTime,
}: {
  venueId: string;
  date: string;
  time: string;
  onSelectTime: (time: string) => void;
}) {
  const t = useT();
  const nav = useNavigation();
  const { data, isPending, isError, error, isRefetching, refetch } = usePacing(venueId, date);

  // The services in the order of the clock, whatever order they were set up in.
  const pacing = [...(data?.pacing ?? [])].sort((a, b) => (a.slots[0]?.time ?? "").localeCompare(b.slots[0]?.time ?? ""));

  return (
    <section aria-labelledby="floor-pacing-title" className="space-y-3">
      {isPending ? (
        <Skeleton className="h-40 w-full" />
      ) : isError && !data ? (
        <LoadError what={t("pacing.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />
      ) : pacing.length === 0 ? (
        <>
          <h2 id="floor-pacing-title" className="px-1 font-display text-xl">{t("pacing.title")}</h2>
          <EmptyState
            icon={GaugeIcon}
            title={t("pacing.empty.title")}
            description={t("pacing.empty.description")}
            action={
              nav && canEditSetup(nav.role) ? (
                <Button className="mt-2" onClick={() => nav.goTo("setup", "services")}>
                  {t("pacing.empty.action")}
                </Button>
              ) : undefined
            }
          />
        </>
      ) : (
        <DayTimeline services={pacing} selectedTime={time} onSelectTime={onSelectTime} />
      )}
    </section>
  );
}

/**
 * The whole day on one strip: each service in turn, its name above its slots. One row to scan instead of a block per
 * service. Only this strip scrolls sideways, never the page; buttons do the same for mouse and keyboard.
 */
function DayTimeline({
  services,
  selectedTime,
  onSelectTime,
}: {
  services: PacingService[];
  selectedTime: string;
  onSelectTime: (time: string) => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const stripRef = useRef<HTMLDivElement>(null);
  const [canScrollBack, setCanScrollBack] = useState(false);
  const [canScrollForward, setCanScrollForward] = useState(false);
  const active = services.map((service) => pacingSlotAtTime(selectedTime, service.slots)).find(Boolean);
  const activeKey = active ? `${active.slot.time}` : undefined;

  const updateScrollState = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) return;
    setCanScrollBack(strip.scrollLeft > 1);
    setCanScrollForward(strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the strip is measured again when the services, and so its width, change
  useEffect(() => {
    updateScrollState();
    window.addEventListener("resize", updateScrollState);
    return () => window.removeEventListener("resize", updateScrollState);
  }, [services, updateScrollState]);

  // Keep the selected moment in view, including after a reload or a change in the time picker.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the selected moment is read from the page, which changes with these values
  useEffect(() => {
    const strip = stripRef.current;
    const selected = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !selected) return;
    const left = selected.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
    strip.scrollLeft = Math.max(0, left - (strip.clientWidth - selected.offsetWidth) / 2);
    updateScrollState();
  }, [selectedTime, services, updateScrollState]);

  const scroll = (direction: -1 | 1) => {
    const strip = stripRef.current;
    if (!strip) return;
    const distance = Math.max(150, strip.clientWidth * 0.7) * direction;
    if (typeof strip.scrollBy === "function") {
      strip.scrollBy({ left: distance, behavior: "smooth" });
    } else {
      strip.scrollLeft += distance;
      updateScrollState();
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-1">
        <div className="min-w-0">
          <h2 id="floor-pacing-title" className="font-display text-xl">{t("pacing.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("pacing.floorHint")}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1 max-sm:hidden">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="size-11 sm:size-9"
            aria-label={t("pacing.scrollEarlier")}
            disabled={!canScrollBack}
            onClick={() => scroll(-1)}
          >
            <ChevronLeftIcon aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="size-11 sm:size-9"
            aria-label={t("pacing.scrollLater")}
            disabled={!canScrollForward}
            onClick={() => scroll(1)}
          >
            <ChevronRightIcon aria-hidden="true" />
          </Button>
        </div>
      </div>
      <div className="min-w-0 rounded-xl border bg-card">
        {/* biome-ignore lint/a11y/useSemanticElements: a named region that scrolls sideways; tests and screen readers find it by that role */}
        <div
          ref={stripRef}
          role="region"
          aria-label={t("pacing.scrollRegionDay")}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls must take focus, so the keyboard can scroll it
          tabIndex={0}
          onScroll={updateScrollState}
          data-testid="booking-load-strip"
          className="flex min-w-0 snap-x snap-proximity divide-x overflow-x-auto overscroll-x-contain rounded-xl focus-visible:outline-2 focus-visible:outline-primary"
        >
          {services.map((service) => {
            const peak = peakSlot(service.slots);
            return (
              <section key={service.service} aria-label={service.service} data-testid="booking-load-service" className="shrink-0 px-2 pt-2.5 pb-2 sm:px-3">
                {/* The name stays in view while its slots scroll under it. */}
                <div className="sticky left-2 flex w-max max-w-[calc(100vw-5rem)] items-baseline gap-2 pb-1.5 pl-1 max-xs:max-w-[calc(100vw-3.5rem)] max-xs:flex-col max-xs:items-start max-xs:gap-0 sm:left-3">
                  <h3 className="font-display text-base first-letter:uppercase">{service.service}</h3>
                  <span className="truncate text-xs text-muted-foreground tabular-nums max-xs:whitespace-normal">
                    {peak
                      ? t("pacing.peak", { covers: peak.covers, capacity: peak.capacity, time: displayTime(peak.time) })
                      : t("pacing.nothingBooked")}
                  </span>
                </div>
                <div className="flex gap-1">
                  {service.slots.map((slot) => (
                    <SlotColumn key={slot.time} slot={slot} selected={slot.time === activeKey} onSelectTime={onSelectTime} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-1 text-sm text-muted-foreground">
        <Legend level="low" label={t("pacing.level.low")} hint={t("pacing.hint.low", { percent: MEDIUM_FROM * 100 })} />
        <Legend
          level="medium"
          label={t("pacing.level.medium")}
          hint={t("pacing.hint.medium", { from: MEDIUM_FROM * 100, to: HIGH_FROM * 100 - 1 })}
        />
        <Legend level="high" label={t("pacing.level.high")} hint={t("pacing.hint.high", { percent: HIGH_FROM * 100 })} />
        <span className="text-xs sm:hidden">{t("pacing.scrollHint")}</span>
      </div>
    </>
  );
}

function SlotColumn({
  slot,
  selected,
  onSelectTime,
}: {
  slot: PacingSlot;
  selected: boolean;
  onSelectTime: (time: string) => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const level = pacingLevel(slot);
  const ratio = Math.min(pacingRatio(slot), 1);
  const style = LEVEL[level];
  return (
    <button
      type="button"
      data-testid={`floor-slot-${slot.time}`}
      aria-pressed={selected}
      aria-label={t("pacing.slotTitle", { time: displayTime(slot.time), covers: slot.covers, capacity: slot.capacity })}
      onClick={() => onSelectTime(slot.time)}
      className={cn(
        "flex w-14 shrink-0 snap-start flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary max-sm:w-[3.75rem]",
        selected && "bg-accent ring-2 ring-primary ring-inset",
      )}
      title={t("pacing.slotTitle", { time: displayTime(slot.time), covers: slot.covers, capacity: slot.capacity })}
    >
      <div className="flex h-10 w-full items-end overflow-hidden rounded-md bg-muted/70">
        {slot.covers > 0 && (
          <div
            className={cn("w-full rounded-md transition-[height]", style.bar)}
            style={{ height: `${Math.max(ratio * 100, 6)}%` }}
          />
        )}
      </div>
      <div className={cn("whitespace-nowrap text-xs leading-4 font-semibold tabular-nums", selected ? "text-foreground" : "text-muted-foreground")}>
        {displayTime(slot.time)}
      </div>
      {/* Guests booked. The seats it is out of are the same for every slot, so they are said once, in the legend. */}
      <div className={cn("whitespace-nowrap text-[0.6875rem] leading-4 tabular-nums", slot.covers > 0 ? style.text : "text-muted-foreground/70")}>
        {slot.covers > 0 ? (
          <span aria-hidden="true" className="inline-flex items-center gap-0.5 font-semibold">
            <UsersIcon className="size-3" />
            {slot.covers}
          </span>
        ) : (
          <span aria-hidden="true">—</span>
        )}
      </div>
    </button>
  );
}

function Legend({ level, label, hint }: { level: PacingLevel; label: string; hint: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden="true" className={cn("size-3 rounded", LEVEL[level].swatch)} />
      <span className="font-medium text-foreground">{label}</span>
      <span className="text-xs">{hint}</span>
    </span>
  );
}
