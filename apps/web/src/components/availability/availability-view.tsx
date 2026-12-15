import { useEffect, useState } from "react";
import { BanIcon, CalendarXIcon, CircleDotIcon, CircleIcon } from "lucide-react";
import { cn } from "cn";
import { DayNav } from "@/components/day-nav";
import { EmptyState } from "@/components/empty-state";
import { AsyncContent } from "@/components/async-content";
import { canEditSetup, useNavigation } from "@/components/layout/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { servicesInOrder } from "@/components/reservation/time-options";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAvailability } from "@/hooks/use-availability";
import { usePacing } from "@/hooks/use-pacing";
import { useT } from "@/i18n";
import { useUrlDate, useUrlPartySize } from "@/lib/url-state";
import type { AvailabilitySlot, PacingSlot } from "@/lib/api";
import { SlotExplanation } from "@/components/availability/slot-explanation";
import { NewReservationDialog } from "@/components/reservation/new-reservation-dialog";
import { useTimeDisplay } from "@/lib/time-format";

/** From this share of the pacing limit on, a free time is shown as nearly full. */
const NEARLY_FULL = 0.8;

export function AvailabilityView({ venueId }: { venueId: string }) {
  const t = useT();
  const nav = useNavigation();
  const [date, setDate] = useUrlDate();
  const [partySize, setPartySize] = useUrlPartySize();
  // What the number field shows while it is being typed in; the address only ever holds a whole party.
  const [typed, setTyped] = useState(partySize);
  useEffect(() => setTyped(partySize), [partySize]);
  const [slot, setSlot] = useState<{ time: string } | null>(null);
  const { data, isPending, isError, error, isRefetching, refetch } = useAvailability(venueId, date, partySize);
  const pacing = usePacing(venueId, date);

  const services = servicesInOrder(data?.availability);
  const load = new Map<string, PacingSlot>((pacing.data?.pacing ?? []).flatMap((service) => service.slots.map((item) => [`${service.service}|${item.time}`, item] as const)));

  return (
    <div className="space-y-5">
      <PageHeader title={t("availability.title")} description={t("availability.subtitle", { count: partySize })} />

      <div className="grid gap-x-8 gap-y-4 rounded-xl border bg-card p-4 lg:grid-cols-[auto_minmax(0,28rem)] lg:items-end lg:justify-between">
        <div className="space-y-1.5">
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
        emptyContent={
          <EmptyState
            icon={CalendarXIcon}
            title={t("availability.empty.title")}
            description={t("availability.empty.description")}
            action={nav && canEditSetup(nav.role) && (
              <Button className="mt-2" onClick={() => nav.goTo("setup", "services")}>
                {t("availability.empty.action")}
              </Button>
            )}
          />
        }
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
      />
    </div>
  );
}

function ServiceSlots({
  service,
  venueId,
  date,
  partySize,
  slots,
  loadOf,
  onSelect,
}: {
  service: string;
  venueId: string;
  date: string;
  partySize: number;
  slots: AvailabilitySlot[];
  loadOf: (time: string) => PacingSlot | undefined;
  onSelect: (time: string) => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const free = slots.filter((s) => s.available).length;
  const first = slots[0]?.time;
  const last = slots[slots.length - 1]?.time;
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
          {free > 0
            ? t("availability.freeOf", { free, total: slots.length })
            : t("availability.noneFree", { guests: t("common.guests", { count: partySize }) })}
        </span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-2 rounded-xl border bg-card p-3 sm:p-4">
        {slots.map((slot) => {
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
