import { isGone } from "@/components/agenda/agenda-list";
import { useT } from "@/i18n";
import { totalCovers, type PreShiftRow } from "@/lib/pre-shift";

/** The day's counts, whatever is printed; cancelled and no-show rows that are also listed are named apart. */
export function PrintCounts({ rows }: { rows: PreShiftRow[] }) {
  const t = useT();
  // TODO(print): Replaced originals of a join count as "cancelled or no-show also listed", so the line says a party was
  // cancelled when it was only joined into another. The printed header then overstates the cancellations of the day.
  const day = rows.filter((row) => !isGone(row.reservation));
  const alsoListed = rows.length - day.length;
  return (
    <>
      {t("preshift.reservations", { count: day.length })} · {t("preshift.covers", { count: totalCovers(day) })}
      {alsoListed > 0 && <> · {t("preshift.print.alsoListed", { count: alsoListed })}</>}
    </>
  );
}
