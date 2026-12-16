import type { ReactNode } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { PacingService } from "@/lib/api";
import { HIGH_FROM, MEDIUM_FROM, pacingSlotAtTime, peakSlot, type PacingLevel } from "@/lib/pacing";
import { useTimeDisplay } from "@/lib/time-format";
import { LEVEL } from "./pacing-level-styles";
import { SlotColumn } from "./slot-column";
import { useStripScroll } from "./use-strip-scroll";

/**
 * The whole day on one strip: each service in turn, its name above its slots. One row to scan instead of a block per
 * service. Only this strip scrolls sideways, never the page; buttons do the same for mouse and keyboard.
 */
export function DayTimeline({
  services,
  selectedTime,
  onSelectTime,
}: {
  services: PacingService[];
  selectedTime: string;
  onSelectTime: (time: string) => void;
}) {
  const t = useT();
  const { stripRef, canScrollBack, canScrollForward, updateScrollState, scroll } = useStripScroll(services, selectedTime);
  const active = services.map((service) => pacingSlotAtTime(selectedTime, service.slots)).find(Boolean);
  const activeKey = active ? `${active.slot.time}` : undefined;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 px-1">
        <div className="min-w-0">
          <h2 id="floor-pacing-title" className="font-display text-xl">{t("pacing.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("pacing.floorHint")}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1 max-sm:hidden">
          <ScrollButton label={t("pacing.scrollEarlier")} disabled={!canScrollBack} onClick={() => scroll(-1)}>
            <ChevronLeftIcon aria-hidden="true" />
          </ScrollButton>
          <ScrollButton label={t("pacing.scrollLater")} disabled={!canScrollForward} onClick={() => scroll(1)}>
            <ChevronRightIcon aria-hidden="true" />
          </ScrollButton>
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
          className="flex min-w-0 snap-x snap-proximity divide-x overflow-x-auto overscroll-x-contain rounded-xl focus-visible:outline-2 focus-visible:outline-tint"
        >
          {services.map((service) => (
            <ServiceColumn key={service.service} service={service} activeKey={activeKey} onSelectTime={onSelectTime} />
          ))}
        </div>
      </div>
      <PacingLegend />
    </>
  );
}

function ScrollButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button type="button" variant="outline" size="icon-sm" className="size-11 sm:size-9" aria-label={label} disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  );
}

function ServiceColumn({
  service,
  activeKey,
  onSelectTime,
}: {
  service: PacingService;
  activeKey: string | undefined;
  onSelectTime: (time: string) => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const peak = peakSlot(service.slots);
  return (
    <section aria-label={service.service} data-testid="booking-load-service" className="shrink-0 px-2 pt-2.5 pb-2 sm:px-3">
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
}

function PacingLegend() {
  const t = useT();
  return (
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
