import { type ReactNode, useState } from "react";
import { ClipboardListIcon } from "lucide-react";
import { cn } from "cn";
import { EmptyState } from "@/components/empty-state";
import { LoadError } from "@/components/load-error";
import { AnimatedRows } from "@/components/ui/motion-list";
import { Skeleton } from "@/components/ui/skeleton";
import { useArrival } from "@/components/ui/use-arrival";
import { Stat } from "@/components/stat";
import { useT } from "@/i18n";
import type { FloorTable } from "@/lib/api";
import { LARGE_PARTY_MIN, totalCovers, type PreShiftRow } from "@/lib/pre-shift";
import { parseReservationCommentary } from "@/lib/reservation-commentary";
import { useTwelveHour } from "@/lib/time-format";
import { PreShiftRowView } from "./pre-shift-row";
import { usePreShiftRows } from "./use-pre-shift-rows";

/** The totals and the list as they will stand, so the figures arrive in the places held for them. */
function PreShiftSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl border bg-card px-4 py-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((n) => (
          <div key={n}>
            <Skeleton className="h-4 w-20" />
            <Skeleton className="mt-0.5 h-8 w-10" />
          </div>
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

/**
 * The list of parties. From a tablet up the rows share its columns, so the widest party label sets its column and
 * none is cut off; the first column holds a row's left border and padding besides the time, which needs more room
 * as "12:30 PM" than as "18:30". `fade` is for a list that replaces another.
 */
function PartyList({ fade, children }: { fade: boolean; children: ReactNode }) {
  const twelveHour = useTwelveHour();
  return (
    <ul
      className={cn(
        "divide-y overflow-hidden rounded-xl border bg-card md:grid md:gap-x-4 print:rounded-none print:border-x-0",
        twelveHour
          ? "md:grid-cols-[6.75rem_minmax(0,13rem)_max-content_8rem_minmax(0,1fr)]"
          : "md:grid-cols-[5.25rem_minmax(0,13rem)_max-content_8rem_minmax(0,1fr)]",
        fade && "animate-fade",
      )}
    >
      {children}
    </ul>
  );
}

/** What the list shows once there is something to show: the load state, or the parties and their totals. */
export function PreShiftBody({
  venueId,
  date,
  time,
  floorTables,
  onOpen,
}: {
  venueId: string;
  date: string;
  time: string;
  floorTables: FloorTable[];
  onOpen?: (reservationId: string) => void;
}) {
  const t = useT();
  const { agenda, rows, missingPending, missingError, missingFetching, retryMissing } = usePreShiftRows(venueId, date, time, floorTables);
  const waiting = agenda.isPending || missingPending;
  const arrival = useArrival(waiting);
  // Another time or day is another list: it fades in whole, while a party that comes or goes at the same time
  // arrives or leaves on its own, as in the other lists. The list the view opens with just shows.
  const [firstList] = useState(`${date}:${time}`);
  const list = `${date}:${time}`;

  if (waiting) return <PreShiftSkeleton />;
  if (agenda.isError && !agenda.data) {
    return (
      <LoadError
        className={arrival}
        what={t("preshift.loadWhat")}
        error={agenda.error}
        retrying={agenda.isRefetching}
        onRetry={() => void agenda.refetch()}
      />
    );
  }
  if (missingError && rows.length === 0) {
    return <LoadError className={arrival} what={t("preshift.loadWhat")} error={missingError.error} retrying={missingFetching} onRetry={retryMissing} />;
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        className={arrival}
        icon={ClipboardListIcon}
        title={t("preshift.empty.title")}
        description={t("preshift.empty.description")}
      />
    );
  }
  const reservedIds = new Set(floorTables.filter((table) => table.occupied).map((table) => table.reservationId));
  return (
    <div className={cn("space-y-4", arrival)}>
      {missingError && (
        <LoadError what={t("preshift.loadWhat")} error={missingError.error} compact retrying={missingFetching} onRetry={retryMissing} />
      )}
      <PreShiftTotals rows={rows} />
      <PartyList key={list} fade={list !== firstList}>
        <AnimatedRows>
          {rows.map((row) => (
            <PreShiftRowView
              key={row.reservation.id}
              row={row}
              selectedDate={date}
              reservedAtTime={reservedIds.has(row.reservation.id)}
              onOpen={onOpen ? () => onOpen(row.reservation.id) : undefined}
            />
          ))}
        </AnimatedRows>
      </PartyList>
    </div>
  );
}

/** The counts over the list: as tiles on screen, as one line on paper. */
function PreShiftTotals({ rows }: { rows: PreShiftRow[] }) {
  const t = useT();
  const largeCount = rows.filter((r) => r.large).length;
  const noteCount = rows.filter((r) => parseReservationCommentary(r.commentary).note !== null).length;
  return (
    <>
      <div className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-xl border bg-card px-4 py-3 sm:grid-cols-4 print:hidden">
        <Stat variant="inline" label={t("preshift.stat.reservations")} value={rows.length} />
        <Stat variant="inline" label={t("preshift.stat.covers")} value={totalCovers(rows)} />
        <Stat variant="inline"
          label={t("preshift.stat.large", { min: LARGE_PARTY_MIN })}
          value={largeCount}
          tone={largeCount > 0 ? "warning" : "default"}
        />
        <Stat variant="inline" label={t("preshift.stat.notes")} value={noteCount} />
      </div>
      <p className="hidden text-sm print:block">
        {t("preshift.reservations", { count: rows.length })} ·{" "}
        {t("preshift.covers", { count: totalCovers(rows) })}
        {largeCount > 0 && ` · ${t("preshift.largeCount", { count: largeCount, min: LARGE_PARTY_MIN })}`}
      </p>
    </>
  );
}
