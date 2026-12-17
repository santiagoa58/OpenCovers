import { LoadError } from "@/components/load-error";
import { useT } from "@/i18n";
import { longDate } from "@/lib/date";
import { totalCovers, type PreShiftRow } from "@/lib/pre-shift";

/** What the printout will hold: its range and counts, or why they are not known yet. */
export function PrintPreview({
  date,
  summary,
  rows,
  loading,
  error,
  retrying,
  onRetry,
}: {
  date: string;
  summary: string;
  rows: PreShiftRow[];
  loading: boolean;
  error: unknown;
  retrying: boolean;
  onRetry: () => void;
}) {
  const t = useT();
  return (
    <div className="rounded-lg border bg-muted/40 px-4 py-3 text-sm" aria-live="polite">
      <p className="font-medium">{t("preshift.print.preview")}</p>
      <p className="mt-1 text-muted-foreground">{longDate(date)} · {summary}</p>
      <PreviewCounts rows={rows} loading={loading} error={error} retrying={retrying} onRetry={onRetry} />
    </div>
  );
}

function PreviewCounts({
  rows,
  loading,
  error,
  retrying,
  onRetry,
}: {
  rows: PreShiftRow[];
  loading: boolean;
  error: unknown;
  retrying: boolean;
  onRetry: () => void;
}) {
  const t = useT();
  if (loading) return <p className="mt-1">{t("common.loading")}</p>;
  if (error) return <LoadError compact what={t("preshift.loadWhat")} error={error} retrying={retrying} onRetry={onRetry} />;
  if (rows.length === 0) return <p className="mt-1 text-muted-foreground">{t("preshift.print.noResults")}</p>;
  return (
    <p className="mt-1 tabular-nums">
      {t("preshift.reservations", { count: rows.length })} · {t("preshift.covers", { count: totalCovers(rows) })}
    </p>
  );
}
