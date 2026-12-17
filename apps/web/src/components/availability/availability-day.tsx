import { BanIcon, CircleDotIcon, CircleIcon } from "lucide-react";
import { AsyncContent } from "@/components/async-content";
import { NoOpeningHours } from "@/components/no-opening-hours";
import { useNoOpeningHours } from "@/hooks/use-no-opening-hours";
import { servicesInOrder } from "@/components/reservation/time-options";
import { Skeleton } from "@/components/ui/skeleton";
import { useAvailability } from "@/hooks/use-availability";
import { usePacing } from "@/hooks/use-pacing";
import { useT } from "@/i18n";
import type { PacingSlot } from "@/lib/api";
import { venueNow } from "@/lib/date";
import { useNow } from "@/lib/url-state";
import { ServiceSlots } from "./service-slots";

function SlotLegend() {
  const t = useT();
  return (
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
  );
}

/** The services of one day with the times a party of this size can still be booked at. */
export function AvailabilityDay({
  venueId,
  timezone,
  date,
  partySize,
  onSelect,
}: {
  venueId: string;
  timezone?: string;
  date: string;
  partySize: number;
  onSelect: (time: string) => void;
}) {
  const t = useT();
  const noHours = useNoOpeningHours(venueId);
  const { data, isPending, isError, error, isRefetching, refetch } = useAvailability(venueId, date, partySize);
  const pacing = usePacing(venueId, date);
  // The venue's own hour, when its time zone is known: today's times that have gone by fold away.
  const now = useNow(60_000);
  const clock = timezone ? venueNow(timezone, now) : null;
  const pastBefore = clock && clock.date === date ? clock.time : null;

  const services = servicesInOrder(data?.availability);
  const load = new Map<string, PacingSlot>((pacing.data?.pacing ?? []).flatMap((service) => service.slots.map((item) => [`${service.service}|${item.time}`, item] as const)));

  return (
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
        <SlotLegend />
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
            onSelect={onSelect}
          />
        ))}
      </div>
    </AsyncContent>
  );
}
