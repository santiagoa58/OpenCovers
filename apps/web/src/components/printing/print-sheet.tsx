import { ReservationAnnotations } from "@/components/reservation/reservation-annotations";
import { useT } from "@/i18n";
import { longDate } from "@/lib/date";
import { totalCovers, type PreShiftRow } from "@/lib/pre-shift";
import { useTimeDisplay } from "@/lib/time-format";
import { RECONFIRMATION, STATUS_LABEL } from "./print-model";

/** The list as it prints: a plain table in a body-level root, hidden on screen. */
export function ReservationPrintSheet({
  date,
  range,
  rows,
  includeNotes,
}: {
  date: string;
  range: string;
  rows: PreShiftRow[];
  includeNotes: boolean;
}) {
  const t = useT();
  return (
    <section data-reservation-print-root className="hidden print:block" aria-label={t("preshift.print.reportTitle")}>
      <header className="mb-5 border-b pb-3">
        <h1 className="text-2xl font-bold">{t("preshift.print.reportTitle")}</h1>
        <p className="mt-1 text-sm">{longDate(date)} · {range}</p>
        <p className="mt-1 text-sm">
          {t("preshift.reservations", { count: rows.length })} · {t("preshift.covers", { count: totalCovers(rows) })}
        </p>
      </header>
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b">
            <th className="py-2 pr-2">{t("preshift.print.colTime")}</th>
            <th className="py-2 pr-2">{t("preshift.print.colGuest")}</th>
            <th className="py-2 pr-2">{t("preshift.print.colGuests")}</th>
            <th className="py-2 pr-2">{t("preshift.print.colTables")}</th>
            <th className="py-2">{t("preshift.print.colStatus")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <PrintRow key={row.reservation.id} row={row} date={date} includeNotes={includeNotes} />
          ))}
        </tbody>
      </table>
    </section>
  );
}

function PrintRow({ row, date, includeNotes }: { row: PreShiftRow; date: string; includeNotes: boolean }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const { reservation, tableNames, commentary } = row;
  const reconfirmation = reservation.reconfirmation && RECONFIRMATION[reservation.reconfirmation];
  const statusKey = STATUS_LABEL[reservation.status];
  return (
    <tr className="border-b align-top">
      <td className="py-2 pr-2 whitespace-nowrap tabular-nums">{displayTime(reservation.time)}</td>
      <td className="py-2 pr-2">
        <span className="font-semibold">{reservation.guest.name || "—"}</span>
        {reservation.date !== date && <span className="block text-xs">{longDate(reservation.date)}</span>}
        {reservation.guest.contact && <span className="block text-xs">{reservation.guest.contact}</span>}
        <ReservationAnnotations commentary={commentary} variant="print" includeStaffNotes={includeNotes} />
      </td>
      <td className="py-2 pr-2 tabular-nums">{reservation.partySize}</td>
      <td className="py-2 pr-2">{tableNames.length ? tableNames.join(", ") : t("preshift.unassigned")}</td>
      <td className="py-2">
        {statusKey ? t(statusKey) : reservation.status}
        {reconfirmation && <span className="mt-1 block text-xs">{t("preshift.print.reconfirmation", { status: t(reconfirmation) })}</span>}
      </td>
    </tr>
  );
}
