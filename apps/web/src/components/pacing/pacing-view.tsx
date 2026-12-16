import { cn } from "cn";
import { LoadError } from "@/components/load-error";
import { NoOpeningHours } from "@/components/no-opening-hours";
import { useNoOpeningHours } from "@/hooks/use-no-opening-hours";
import { Skeleton } from "@/components/ui/skeleton";
import { useArrival } from "@/components/ui/use-arrival";
import { usePacing } from "@/hooks/use-pacing";
import { useT } from "@/i18n";
import { DayTimeline } from "./day-timeline";

type PacingViewProps = {
  venueId: string;
  date: string;
  time: string;
  onSelectTime: (time: string) => void;
};

export function PacingView(props: PacingViewProps) {
  // The chart fades in where its placeholder stood.
  const arrival = useArrival(usePacing(props.venueId, props.date).isPending);
  return (
    <section aria-labelledby="floor-pacing-title" className={cn("space-y-3", arrival)}>
      <PacingBody {...props} />
    </section>
  );
}

function PacingBody({ venueId, date, time, onSelectTime }: PacingViewProps) {
  const t = useT();
  const { data, isPending, isError, error, isRefetching, refetch } = usePacing(venueId, date);
  const noHours = useNoOpeningHours(venueId);

  // The services in the order of the clock, whatever order they were set up in.
  const pacing = [...(data?.pacing ?? [])].sort((a, b) => (a.slots[0]?.time ?? "").localeCompare(b.slots[0]?.time ?? ""));

  if (isPending) return <Skeleton className="h-40 w-full" />;
  if (isError && !data) {
    return <LoadError what={t("pacing.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />;
  }
  if (pacing.length === 0) {
    return (
      <>
        <h2 id="floor-pacing-title" className="px-1 font-display text-xl">{t("pacing.title")}</h2>
        {/* Nothing to chart: the venue has no opening hours, or none on this day. */}
        <NoOpeningHours venueId={venueId} scope={noHours ? "venue" : "day"} />
      </>
    );
  }
  return <DayTimeline services={pacing} selectedTime={time} onSelectTime={onSelectTime} />;
}
