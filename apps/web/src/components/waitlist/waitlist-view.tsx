import { useState } from "react";
import { PlusIcon } from "lucide-react";
import { AsyncContent } from "@/components/async-content";
import { NoOpeningHours } from "@/components/no-opening-hours";
import { useNoOpeningHours } from "@/hooks/use-no-opening-hours";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { AnimatedRows } from "@/components/ui/motion-list";
import { useWaitlist } from "@/hooks/use-waitlist";
import { useT } from "@/i18n";
import { usePendingIds } from "@/lib/deferred";
import { useNow } from "@/lib/url-state";
import { AddWaitlistDialog } from "./add-waitlist-dialog";
import { useWaitlistActions } from "./use-waitlist-actions";
import { REMOVE_KIND } from "./waitlist-actions";
import { EmptyWaitlist, WaitlistLegend, WaitlistSkeleton, WaitlistSummary } from "./waitlist-parts";
import { WaitlistRow } from "./waitlist-row";

export function WaitlistView({ venueId }: { venueId: string }) {
  const t = useT();
  const { data, isPending, isError, error, isRefetching, refetch } = useWaitlist(venueId);
  const noHours = useNoOpeningHours(venueId);
  const [addOpen, setAddOpen] = useState(false);
  const { seating, seat, remove } = useWaitlistActions(venueId);
  // A party whose removal still waits for Undo is already gone from the list: that is what the person asked for.
  const leaving = usePendingIds(REMOVE_KIND);
  // The waits tick on, whether or not the list is fetched again.
  const now = useNow(30_000).getTime();

  // First come, first seated: the queue is shown oldest first.
  const entries = [...(data?.entries ?? [])]
    .filter((entry) => !leaving.includes(entry.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("waitlist.title")}
        description={t("waitlist.subtitle")}
        actions={
          <Button onClick={() => setAddOpen(true)}>
            <PlusIcon /> {t("waitlist.addParty")}
          </Button>
        }
      />

      {/* A waiting party is seated as a walk-in, which needs opening hours: say so before someone is kept waiting. */}
      {noHours && <NoOpeningHours venueId={venueId} variant="inline" />}

      <AsyncContent
        loading={isPending}
        error={isError && !data ? error : null}
        retrying={isRefetching}
        onRetry={() => void refetch()}
        what={t("waitlist.loadWhat")}
        empty={entries.length === 0}
        loadingContent={<WaitlistSkeleton />}
        emptyContent={<EmptyWaitlist onAdd={() => setAddOpen(true)} />}
        className="space-y-5"
      >
        <WaitlistSummary entries={entries} now={now} />
        <ol className="relative divide-y overflow-hidden rounded-xl border bg-card">
          <AnimatedRows>
          {entries.map((entry, index) => (
            <WaitlistRow
              key={entry.id}
              entry={entry}
              position={index + 1}
              now={now}
              seating={seating === entry.id}
              disabled={seating !== null}
              onSeat={() => void seat(entry)}
              onRemove={() => remove(entry)}
            />
          ))}
          </AnimatedRows>
        </ol>
        <WaitlistLegend />
      </AsyncContent>

      <AddWaitlistDialog venueId={venueId} open={addOpen} onOpenChange={setAddOpen} />
    </div>
  );
}
