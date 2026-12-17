import { useState } from "react";
import { CircleDotIcon, CircleIcon, ChevronDownIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { SlotExplanation } from "@/components/availability/slot-explanation";
import { useT } from "@/i18n";
import type { AvailabilitySlot, PacingSlot } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";
import { isNearlyFull, pastSlotCount } from "./slot-math";

type ServiceSlotsProps = {
  service: string;
  venueId: string;
  date: string;
  partySize: number;
  slots: AvailabilitySlot[];
  /** The venue's time now when the day shown is today; null on any other day. */
  pastBefore: string | null;
  loadOf: (time: string) => PacingSlot | undefined;
  onSelect: (time: string) => void;
};

export function ServiceSlots({ service, venueId, date, partySize, slots: all, pastBefore, loadOf, onSelect }: ServiceSlotsProps) {
  const t = useT();
  const past = pastSlotCount(all, pastBefore);
  const [showPast, setShowPast] = useState(false);
  const slots = showPast ? all : all.slice(past);
  return (
    <section className="space-y-2">
      <ServiceHeading service={service} slots={all} past={past} partySize={partySize} />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-2 rounded-xl border bg-card p-3 sm:p-4">
        {past > 0 && (
          <button
            type="button"
            aria-expanded={showPast}
            onClick={() => setShowPast((open) => !open)}
            className="col-span-full flex min-h-11 items-center justify-between gap-2 rounded-lg px-2 text-left text-sm text-muted-foreground transition-colors outline-none hover:bg-muted active:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:min-h-9"
          >
            {t(showPast ? "availability.past.hide" : "availability.past.show", { count: past })}
            <ChevronDownIcon aria-hidden="true" className={cn("size-4 shrink-0 transition-transform duration-base", showPast && "rotate-180")} />
          </button>
        )}
        {slots.map((slot, index) =>
          slot.available ? (
            <FreeSlot key={slot.time} time={slot.time} load={loadOf(slot.time)} gone={showPast && index < past} onSelect={onSelect} />
          ) : (
            <SlotExplanation
              key={slot.time}
              venueId={venueId}
              date={date}
              time={slot.time}
              partySize={partySize}
              onPickNearest={onSelect}
            />
          ),
        )}
      </div>
    </section>
  );
}

/** The service's name and hours, and how many of its coming times are free. */
function ServiceHeading({ service, slots, past, partySize }: { service: string; slots: AvailabilitySlot[]; past: number; partySize: number }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const over = past > 0 && past === slots.length;
  const upcoming = slots.length - past;
  const free = slots.slice(past).filter((s) => s.available).length;
  const first = slots[0]?.time;
  const last = slots[slots.length - 1]?.time;
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-1">
      <div className="flex items-baseline gap-2.5">
        <h2 className="font-display text-lg first-letter:uppercase">{service}</h2>
        {first && last && (
          <span className="text-sm text-muted-foreground tabular-nums">
            {displayTime(first)} – {displayTime(last)}
          </span>
        )}
      </div>
      <span className={cn("text-sm tabular-nums", free > 0 ? "font-medium text-success" : "text-muted-foreground")}>
        {over && t("availability.over")}
        {!over && free > 0 && t("availability.freeOf", { free, total: upcoming })}
        {!over && free === 0 && t("availability.noneFree", { guests: t("common.guests", { count: partySize }) })}
      </span>
    </div>
  );
}

function FreeSlot({ time, load, gone, onSelect }: { time: string; load: PacingSlot | undefined; gone: boolean; onSelect: (time: string) => void }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const nearlyFull = isNearlyFull(load);
  const Icon = nearlyFull ? CircleDotIcon : CircleIcon;
  return (
    <Button
      type="button"
      variant="outline"
      aria-label={nearlyFull ? t("availability.slot.nearlyFullLabel", { time: displayTime(time) }) : displayTime(time)}
      onClick={() => onSelect(time)}
      className={cn(
        "h-11 justify-start gap-1.5 px-2.5 font-semibold tabular-nums text-foreground sm:h-10",
        gone && "opacity-60",
        nearlyFull
          ? "border-warning/50 bg-warning-soft hover:border-warning hover:bg-warning-soft"
          : "border-success/40 bg-success-soft/60 hover:border-success hover:bg-success-soft",
      )}
    >
      <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", nearlyFull ? "text-warning" : "fill-success text-success")} />
      {displayTime(time)}
    </Button>
  );
}
