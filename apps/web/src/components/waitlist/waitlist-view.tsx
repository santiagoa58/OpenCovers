import { useEffect, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ArmchairIcon, PlusIcon } from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "cn";
import { AsyncContent } from "@/components/async-content";
import { EmptyState } from "@/components/empty-state";
import { NoOpeningHours, useNoOpeningHours } from "@/components/no-opening-hours";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useTables } from "@/hooks/use-tables";
import { useWaitlist } from "@/hooks/use-waitlist";
import { t as say, useT } from "@/i18n";
import { api, type Table, type WaitlistEntry } from "@/lib/api";
import { defer, usePendingIds } from "@/lib/deferred";
import { errorMessage, isApiError } from "@/lib/error-message";
import { AddWaitlistDialog } from "./add-waitlist-dialog";
import { WaitlistRow, waitText, waitTone, type WaitTone } from "./waitlist-row";

/** The kind of a removal that waits for Undo (`lib/deferred.ts`). Its targets are waitlist entry ids. */
export const REMOVE_KIND = "waitlist-remove";

const TONE_TEXT: Record<WaitTone, string> = { ok: "", soon: "text-warning", long: "text-destructive" };

/** Everything a seat or a removal changes: the queue, and the screens that show tables and bookings. */
function refresh(queryClient: QueryClient, venueId: string) {
  for (const key of ["waitlist", "agenda", "floor", "availability", "table-availability", "pacing", "preshift"]) {
    void queryClient.invalidateQueries({ queryKey: [key, venueId] });
  }
}

/**
 * Take a seat back: the walk-in is cancelled and the party waits again in the place it had (C80). It runs from a
 * toast, which outlives this screen, so it touches nothing of the component.
 */
async function unseat(queryClient: QueryClient, venueId: string, entry: WaitlistEntry) {
  try {
    const answer = await api.unseatWaitlist(venueId, entry.id);
    queryClient.setQueryData(["waitlist", venueId], answer);
    toast.success(entry.guestName ? say("waitlist.unseatedNamed", { name: entry.guestName }) : say("waitlist.unseated"));
  } catch (err) {
    const tooLate = isApiError(err, "invalid_transition");
    toast.error(tooLate ? say("waitlist.unseatTooLate") : errorMessage(err, say("waitlist.unseatFailed")));
  } finally {
    refresh(queryClient, venueId);
  }
}

export function WaitlistView({ venueId }: { venueId: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, isRefetching, refetch } = useWaitlist(venueId);
  const tables = useTables(venueId).data?.tables;
  const noHours = useNoOpeningHours(venueId);
  const [addOpen, setAddOpen] = useState(false);
  const [seating, setSeating] = useState<string | null>(null);
  // A party whose removal still waits for Undo is already gone from the list: that is what the person asked for.
  const leaving = usePendingIds(REMOVE_KIND);
  // The waits tick on, whether or not the list is fetched again.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // First come, first seated: the queue is shown oldest first.
  const entries = [...(data?.entries ?? [])]
    .filter((entry) => !leaving.includes(entry.id))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const guests = entries.reduce((n, entry) => n + entry.partySize, 0);
  const longest = entries[0];

  async function seat(entry: WaitlistEntry) {
    setSeating(entry.id);
    try {
      const reservation = await api.seatWaitlist(venueId, entry.id);
      queryClient.setQueryData<{ entries: WaitlistEntry[] }>(["waitlist", venueId], (current) =>
        current ? { ...current, entries: current.entries.filter((item) => item.id !== entry.id) } : current,
      );
      toast.success(seatedMessage(entry, reservation.tables ?? [], tables), {
        action: { label: t("common.undo"), onClick: () => void unseat(queryClient, venueId, entry) },
      });
    } catch (err) {
      toast.error(errorMessage(err, t("waitlist.seatFailed")));
    } finally {
      setSeating(null);
      refresh(queryClient, venueId);
    }
  }

  function remove(entry: WaitlistEntry) {
    const name = entry.guestName;
    defer({
      id: `waitlist:${entry.id}`,
      kind: REMOVE_KIND,
      target: entry.id,
      message: name ? say("waitlist.removedNamed", { name }) : say("waitlist.removed"),
      send: ({ keepalive }) => api.cancelWaitlist(venueId, entry.id, { keepalive }),
      onSent: (answer) => {
        queryClient.setQueryData(["waitlist", venueId], answer);
        refresh(queryClient, venueId);
      },
      onUndo: () => toast.info(name ? say("waitlist.keptNamed", { name }) : say("waitlist.kept")),
      onFailed: (err) => {
        toast.error(errorMessage(err, name ? say("waitlist.removeFailedNamed", { name }) : say("waitlist.removeFailed")));
        refresh(queryClient, venueId);
      },
    });
  }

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
        loadingContent={
          <div className="space-y-3">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        }
        emptyContent={
          <EmptyState
            icon={ArmchairIcon}
            title={t("waitlist.empty.title")}
            description={t("waitlist.empty.description")}
            action={
              <Button variant="outline" onClick={() => setAddOpen(true)}>
                <PlusIcon /> {t("waitlist.addParty")}
              </Button>
            }
          />
        }
      >
        <dl data-testid="waitlist-summary" className="grid grid-cols-3 divide-x overflow-hidden rounded-xl border bg-card max-xs:grid-cols-1 max-xs:divide-x-0 max-xs:divide-y">
          <Figure label={t("waitlist.stat.parties")} value={entries.length} />
          <Figure label={t("waitlist.stat.guests")} value={guests} />
          <Figure
            label={t("waitlist.stat.longestWait")}
            value={longest ? waitText(longest.createdAt, now) : "—"}
            className={longest ? TONE_TEXT[waitTone(longest.createdAt, now)] : undefined}
          />
        </dl>

        <ol className="divide-y overflow-hidden rounded-xl border bg-card">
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
        </ol>

        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-full bg-warning" />
            {t("waitlist.legend.soon")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-full bg-destructive" />
            {t("waitlist.legend.long")}
          </span>
        </p>
      </AsyncContent>

      <AddWaitlistDialog venueId={venueId} open={addOpen} onOpenChange={setAddOpen} />
    </div>
  );
}

/** One figure of the summary: the number with the word that says what it counts. */
function Figure({ label, value, className }: { label: string; value: string | number; className?: string }) {
  return (
    <div className="flex min-w-0 flex-col-reverse px-3 py-2.5 max-xs:flex-row max-xs:items-baseline max-xs:justify-between max-xs:gap-3 max-2xs:flex-col-reverse max-2xs:items-start max-2xs:gap-0 sm:px-4">
      <dt className="truncate text-xs text-muted-foreground max-xs:text-sm max-xs:whitespace-normal">{label}</dt>
      <dd className={cn("font-display text-2xl whitespace-nowrap tabular-nums", className)}>{value}</dd>
    </div>
  );
}

function seatedMessage(entry: WaitlistEntry, tableIds: string[], tables: Table[] | undefined): string {
  const names = tableIds.map((id) => tables?.find((table) => table.id === id)?.name).filter((name): name is string => Boolean(name));
  const where = names.join(", ");
  if (entry.guestName) {
    return where ? say("waitlist.seatedNamedAt", { name: entry.guestName, tables: where }) : say("waitlist.seatedNamed", { name: entry.guestName });
  }
  return where ? say("waitlist.seatedAt", { tables: where }) : say("waitlist.seated");
}
