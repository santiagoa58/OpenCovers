import { cn } from "cn";
import { Pill } from "@/components/pill";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useArrival } from "@/components/ui/use-arrival";
import { useReservationTrace } from "@/hooks/use-reservation-trace";
import { useT } from "@/i18n";
import { errorMessage } from "@/lib/error-message";
import { actorLabel, channelLabel, eventLabel, traceTime, type TraceEntry } from "@/lib/reservation-trace";
import type { Reservation } from "@/lib/api";
import { useUiStore } from "@/stores/ui-store";

export function ReservationTraceDialog({
  venueId,
  reservation,
  onOpenChange,
}: {
  venueId: string;
  reservation: Reservation | null;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const { data, isPending, isError, error, refetch } = useReservationTrace(
    venueId,
    reservation?.id ?? null,
  );

  return (
    <Dialog open={reservation !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("reservation.trace.title")}</DialogTitle>
          <DialogDescription>
            {reservation?.guest.name
              ? t("reservation.trace.descriptionNamed", { name: reservation.guest.name })
              : t("reservation.trace.description")}
          </DialogDescription>
        </DialogHeader>
        <TraceBody
          entries={data?.entries}
          isPending={isPending}
          isError={isError}
          error={error}
          onRetry={() => void refetch()}
        />
      </DialogContent>
    </Dialog>
  );
}

/** What the trace holds: while it loads, why it did not, or the events in the order they happened. */
function TraceBody({
  entries,
  isPending,
  isError,
  error,
  onRetry,
}: {
  entries: TraceEntry[] | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  const t = useT();
  const arrival = useArrival(isPending);
  if (isPending) {
    return (
      <div className="space-y-3" role="status" aria-label={t("reservation.trace.loading")}>
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }
  if (isError || !entries) {
    return (
      <InlineAlert
        action={
          <Button variant="outline" size="sm" onClick={onRetry}>
            {t("common.tryAgain")}
          </Button>
        }
      >
        {errorMessage(error, t("reservation.trace.failed"))}
      </InlineAlert>
    );
  }
  return (
    <div className={cn("min-w-0 space-y-4", arrival)}>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("reservation.trace.empty")}</p>
      ) : (
        <ol aria-label={t("reservation.trace.events")} className="space-y-3">
          {entries.map((entry) => (
            <TraceItem key={entry.id} entry={entry} />
          ))}
        </ol>
      )}
    </div>
  );
}

// TODO(a11y): The "Technical details" trigger is min-h-6 (24px), far under the 44px tap target on a phone, and the
// time of each event is text-xs (12px). Raise the trigger to 44px on phones and the event time to 14px.
function TraceItem({ entry }: { entry: TraceEntry }) {
  const t = useT();
  const timeFormat = useUiStore((s) => s.timeFormat);
  const actor = actorLabel(entry);
  return (
    <li className="space-y-1 border-l-2 pl-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Pill tone={entry.tone} dot>
          {eventLabel(entry.type).label}
        </Pill>
        <time dateTime={entry.occurredAt} className="text-xs tabular-nums text-muted-foreground">
          {traceTime(entry.occurredAt, timeFormat)}
        </time>
      </div>
      <p className="break-words text-sm font-medium">
        {channelLabel(entry)}
        {actor && <span className="font-normal text-muted-foreground"> · {actor}</span>}
      </p>
      {/* What staff read is above: what happened, when and who. The rest is for whoever debugs an integration. */}
      <Collapsible className="text-xs text-muted-foreground">
        <CollapsibleTrigger className="inline-flex min-h-6 cursor-pointer items-center rounded-sm underline decoration-dotted underline-offset-4 outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {t("reservation.trace.technical")}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <p className="mt-1 tabular-nums">{t("reservation.trace.version", { version: entry.version })}</p>
          {entry.idempotencyKey && (
            <p className="break-all">
              {t("reservation.trace.idempotencyKey")}{" "}
              <code className="font-mono text-foreground">{entry.idempotencyKey}</code>
            </p>
          )}
        </CollapsibleContent>
      </Collapsible>
    </li>
  );
}
