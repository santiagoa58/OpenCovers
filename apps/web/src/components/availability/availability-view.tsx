import { useEffect, useState } from "react";
import { BanIcon, ChevronDownIcon, ChevronLeftIcon, CircleDotIcon, CircleIcon } from "lucide-react";
import { cn } from "cn";
import { DayNav } from "@/components/day-nav";
import { AsyncContent } from "@/components/async-content";
import { useNavigation } from "@/components/layout/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { viewLabel, type ViewId } from "@/components/layout/sidebar";
import { NoOpeningHours, useNoOpeningHours } from "@/components/no-opening-hours";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { servicesInOrder } from "@/components/reservation/time-options";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAvailability } from "@/hooks/use-availability";
import { usePacing } from "@/hooks/use-pacing";
import { useT } from "@/i18n";
import { venueNow } from "@/lib/date";
import { useNow, useUrlDate, useUrlParam, useUrlPartySize } from "@/lib/url-state";
import type { AvailabilitySlot, PacingSlot } from "@/lib/api";
import { SlotExplanation } from "@/components/availability/slot-explanation";
import { NewReservationDialog } from "@/components/reservation/new-reservation-dialog";
import { useTimeDisplay } from "@/lib/time-format";

/** From this share of the pacing limit on, a free time is shown as nearly full. */
const NEARLY_FULL = 0.8;

/**
 * The times of a service that are already behind the venue's clock: the leading run of slots earlier than `now`.
 * A service that runs past midnight lists its small hours last, and those belong to the night ahead, so the run
 * stops at the first slot that is not earlier.
 */
export function pastSlotCount(slots: AvailabilitySlot[], now: string | null): number {
  if (!now) return 0;
  let count = 0;
  let previous = "";
  for (const slot of slots) {
    if (slot.time >= now || slot.time <= previous) break;
    previous = slot.time;
    count += 1;
  }
  return count;
}

/** The screens the free times can be opened from, and so gone back to. */
const ORIGINS: ViewId[] = ["floor", "agenda", "waitlist", "setup", "team"];

/**
 * Every time of a day a party of a given size can still be booked; a tap on one opens the booking form at that
 * time. It has no entry in the menu: it opens from the New reservation form and the + sheet, and its header leads
 * back to the screen it was opened from (`from` in the address), the floor plan when there is none.
 */
export function AvailabilityView({ venueId, timezone }: { venueId: string; timezone?: string }) {
  const t = useT();
  const nav = useNavigation();
  const from = useUrlParam("from");
  const origin = ORIGINS.find((view) => view === from) ?? "floor";
  const noHours = useNoOpeningHours(venueId);
  const [date, setDate] = useUrlDate();
  const [partySize, setPartySize] = useUrlPartySize();
  // What the number field shows while it is being typed in; the address only ever holds a whole party.
  const [typed, setTyped] = useState(partySize);
  useEffect(() => setTyped(partySize), [partySize]);
  const [slot, setSlot] = useState<{ time: string } | null>(null);
  const { data, isPending, isError, error, isRefetching, refetch } = useAvailability(venueId, date, partySize);
  const pacing = usePacing(venueId, date);
  // The venue's own hour, when its time zone is known: today's times that have gone by fold away.
  const now = useNow(60_000);
  const clock = timezone ? venueNow(timezone, now) : null;
  const pastBefore = clock && clock.date === date ? clock.time : null;

  const services = servicesInOrder(data?.availability);
  const load = new Map<string, PacingSlot>((pacing.data?.pacing ?? []).flatMap((service) => service.slots.map((item) => [`${service.service}|${item.time}`, item] as const)));

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        {nav && (
          <Button variant="ghost" size="sm" className="-ml-2.5 min-h-11 text-muted-foreground sm:min-h-0" onClick={() => nav.goTo(origin)}>
            <ChevronLeftIcon aria-hidden="true" />
            <span className="sr-only">{t("availability.back", { screen: viewLabel(origin) })}</span>
            <span aria-hidden="true">{viewLabel(origin)}</span>
          </Button>
        )}
        <PageHeader title={t("availability.title")} description={t("availability.subtitle", { count: partySize })} />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-4 rounded-xl border bg-card p-4 lg:grid-cols-[auto_minmax(0,28rem)] lg:items-end lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t("availability.day")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <DayNav date={date} onChange={setDate} />
          </div>
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t("availability.partySize")}</p>
          <PartySizeField
            label={t("availability.partySize")}
            value={typed}
            onChange={(next) => {
              setTyped(next);
              if (Number.isSafeInteger(next) && next >= 1) setPartySize(next);
            }}
          />
        </div>
      </div>

      <AsyncContent
        loading={isPending}
        error={isError && !data ? error : null}
        retrying={isRefetching}
        onRetry={() => void refetch()}
        what={t("availability.loadWhat")}
        empty={services.length === 0}
        loadingContent={<Skeleton className="h-64 w-full" />}
        emptyContent={<NoOpeningHours venueId={venueId} scope={noHours ? "venue" : "day"} />}
      >
        <div className="space-y-6">
          <ul aria-label={t("availability.legend")} className="flex flex-wrap gap-x-5 gap-y-1.5 px-1 text-sm">
            <li className="inline-flex items-center gap-1.5">
              <CircleIcon aria-hidden="true" className="size-3.5 fill-success text-success" />
              {t("availability.slot.free")}
            </li>
            <li className="inline-flex items-center gap-1.5">
              <CircleDotIcon aria-hidden="true" className="size-3.5 text-warning" />
              {t("availability.slot.nearlyFull")}
            </li>
            <li className="inline-flex items-center gap-1.5 text-muted-foreground">
              <BanIcon aria-hidden="true" className="size-3.5" />
              {t("availability.slot.fullHint")}
            </li>
          </ul>
          {services.map(([service, slots]) => (
            <ServiceSlots
              key={service}
              service={service}
              venueId={venueId}
              date={date}
              partySize={partySize}
              slots={slots}
              pastBefore={pastBefore}
              loadOf={(time) => load.get(`${service}|${time}`)}
              onSelect={(time) => setSlot({ time })}
            />
          ))}
        </div>
      </AsyncContent>

      <NewReservationDialog
        venueId={venueId}
        date={date}
        time={slot?.time ?? ""}
        partySize={partySize}
        open={Boolean(slot)}
        onOpenChange={(open) => !open && setSlot(null)}
        freeTimesLink={false}
      />
    </div>
  );
}

function ServiceSlots({
  service,
  venueId,
  date,
  partySize,
  slots: all,
  pastBefore,
  loadOf,
  onSelect,
}: {
  service: string;
  venueId: string;
  date: string;
  partySize: number;
  slots: AvailabilitySlot[];
  /** The venue's time now when the day shown is today; null on any other day. */
  pastBefore: string | null;
  loadOf: (time: string) => PacingSlot | undefined;
  onSelect: (time: string) => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const past = pastSlotCount(all, pastBefore);
  const [showPast, setShowPast] = useState(false);
  const slots = showPast ? all : all.slice(past);
  const over = past > 0 && past === all.length;
  const upcoming = all.length - past;
  const free = all.slice(past).filter((s) => s.available).length;
  const first = all[0]?.time;
  const last = all[all.length - 1]?.time;
  return (
    <section className="space-y-2">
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
      <div className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-2 rounded-xl border bg-card p-3 sm:p-4">
        {past > 0 && (
          <button
            type="button"
            aria-expanded={showPast}
            onClick={() => setShowPast((open) => !open)}
            className="col-span-full flex min-h-11 items-center justify-between gap-2 rounded-lg px-2 text-left text-sm text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:min-h-9"
          >
            {t(showPast ? "availability.past.hide" : "availability.past.show", { count: past })}
            <ChevronDownIcon aria-hidden="true" className={cn("size-4 shrink-0 transition-transform", showPast && "rotate-180")} />
          </button>
        )}
        {slots.map((slot, index) => {
          const gone = showPast && index < past;
          if (!slot.available) {
            return (
              <SlotExplanation
                key={slot.time}
                venueId={venueId}
                date={date}
                time={slot.time}
                partySize={partySize}
                onPickNearest={onSelect}
              />
            );
          }
          const load = loadOf(slot.time);
          const nearlyFull = Boolean(load && load.capacity > 0 && load.covers / load.capacity >= NEARLY_FULL);
          return (
            <Button
              key={slot.time}
              type="button"
              variant="outline"
              aria-label={nearlyFull ? t("availability.slot.nearlyFullLabel", { time: displayTime(slot.time) }) : displayTime(slot.time)}
              onClick={() => onSelect(slot.time)}
              className={cn(
                "h-11 justify-start gap-1.5 px-2.5 font-semibold tabular-nums text-foreground sm:h-10",
                gone && "opacity-60",
                nearlyFull
                  ? "border-warning/50 bg-warning-soft hover:border-warning hover:bg-warning-soft"
                  : "border-success/40 bg-success-soft/60 hover:border-success hover:bg-success-soft",
              )}
            >
              {nearlyFull ? (
                <CircleDotIcon aria-hidden="true" className="size-3.5 shrink-0 text-warning" />
              ) : (
                <CircleIcon aria-hidden="true" className="size-3.5 shrink-0 fill-success text-success" />
              )}
              {displayTime(slot.time)}
            </Button>
          );
        })}
      </div>
    </section>
  );
}
