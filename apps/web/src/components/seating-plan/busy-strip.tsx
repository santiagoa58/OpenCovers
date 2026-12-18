import { cn } from "cn";
import { useT } from "@/i18n";
import { clockOf } from "@/lib/seating-draft";
import { useTimeDisplay } from "@/lib/time-format";
import { shareOf } from "./timeline-layout";
import type { PlanMoment } from "./use-plan-moment";

/**
 * How busy the day is, one bar for each step of the day as tall as the guests at their tables then, and the time the
 * schedule and the room look at. A tap or a drag along the bars, or the arrow keys, move that time.
 */
export function BusyStrip({ moment, className }: { moment: PlanMoment; className?: string }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const { times, at, step, range, free, room } = moment;
  const most = Math.max(1, ...times.map((time) => time.guests));
  const guests = times.find((time) => time.at === at)?.guests ?? 0;
  const said = t("seating.strip.now", {
    guests: t("common.guests", { count: guests }),
    free: t("seating.strip.free", { count: free, total: room.length }),
  });
  // The control reaches from the middle of the first bar to the middle of the last, so each stop is over its bar.
  const half = `${50 / times.length}%`;
  return (
    <section aria-label={t("seating.strip")} className={cn("rounded-xl border bg-card px-3 pt-2.5 pb-1.5", className)}>
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="text-base font-semibold tabular-nums">{displayTime(clockOf(at))}</span>
        <span className="text-muted-foreground">{said}</span>
      </p>
      <div className="relative mt-1.5 h-12 rounded-md has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50">
        <div aria-hidden="true" className="flex h-full items-end gap-px">
          {times.map((time) => (
            <span
              key={time.at}
              className={cn("min-w-0 flex-1 rounded-t-[3px]", time.at === at ? "bg-tint" : "bg-foreground/20")}
              style={{ height: time.guests ? `${(time.guests / most) * 100}%` : 2 }}
            />
          ))}
        </div>
        <input
          type="range"
          min={range.first}
          max={times.at(-1)?.at ?? range.first}
          step={step}
          value={at}
          onChange={(event) => moment.setAt(Number(event.target.value))}
          aria-label={t("seating.strip.time")}
          aria-valuetext={`${displayTime(clockOf(at))}, ${said}`}
          className="absolute inset-y-0 m-0 h-full cursor-pointer appearance-none opacity-0 [&::-moz-range-thumb]:size-px [&::-webkit-slider-thumb]:size-px [&::-webkit-slider-thumb]:appearance-none"
          style={{ left: half, right: half, width: `calc(100% - 2 * ${half})` }}
        />
      </div>
      {/* TODO(a11y): the hour labels are 11px (text-[11px]); text on the phone layout should be at least 12px
          (text-xs). */}
      <div aria-hidden="true" className="relative mt-1 h-4 text-[11px] text-muted-foreground tabular-nums">
        {range.hours.map((hour, i) => (
          <span
            key={hour}
            // Every other hour on a narrow screen, so the times do not run into each other.
            className={cn("absolute top-0 border-l border-border pl-1 leading-4", i % 2 === 1 && "max-sm:hidden")}
            style={{ left: `${shareOf(hour, range.first, range.last) * 100}%` }}
          >
            {displayTime(clockOf(hour))}
          </span>
        ))}
      </div>
    </section>
  );
}
