import { ClipboardListIcon } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Stat } from "@/components/stat";
import { useT } from "@/i18n";
import type { FloorTable } from "@/lib/api";
import { LARGE_PARTY_MIN, totalCovers, type PreShiftRow } from "@/lib/pre-shift";
import { parseReservationCommentary } from "@/lib/reservation-commentary";
import { PreShiftRowView } from "./pre-shift-row";
import { usePreShiftRows } from "./use-pre-shift-rows";

function PreShiftSkeleton() {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((n) => (
          <Skeleton key={n} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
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

  if (agenda.isPending || missingPending) return <PreShiftSkeleton />;
  if (agenda.isError && !agenda.data) {
    return (
      <LoadError
        what={t("preshift.loadWhat")}
        error={agenda.error}
        retrying={agenda.isRefetching}
        onRetry={() => void agenda.refetch()}
      />
    );
  }
  if (missingError && rows.length === 0) {
    return <LoadError what={t("preshift.loadWhat")} error={missingError.error} retrying={missingFetching} onRetry={retryMissing} />;
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        icon={ClipboardListIcon}
        title={t("preshift.empty.title")}
        description={t("preshift.empty.description")}
      />
    );
  }
  const reservedIds = new Set(floorTables.filter((table) => table.occupied).map((table) => table.reservationId));
  return (
    <>
      {missingError && (
        <LoadError what={t("preshift.loadWhat")} error={missingError.error} compact retrying={missingFetching} onRetry={retryMissing} />
      )}
      <PreShiftTotals rows={rows} />
      <ul className="divide-y overflow-hidden rounded-xl border bg-card print:rounded-none print:border-x-0">
        {rows.map((row) => (
          <PreShiftRowView
            key={row.reservation.id}
            row={row}
            selectedDate={date}
            reservedAtTime={reservedIds.has(row.reservation.id)}
            onOpen={onOpen ? () => onOpen(row.reservation.id) : undefined}
          />
        ))}
      </ul>
    </>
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
