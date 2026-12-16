import { useT } from "@/i18n";
import type { FloorTable } from "@/lib/api";
import { longDate } from "@/lib/date";
import { useTimeDisplay } from "@/lib/time-format";
import { PreShiftBody } from "./pre-shift-body";

/**
 * Contextual reservation details in the Floor plan; date and time come from the floor controls. With `onOpen` each
 * party of the list opens its reservation, as a table of the plan does.
 */
export function PreShiftView({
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
  const displayTime = useTimeDisplay();

  return (
    <section
      aria-labelledby="floor-reservation-details-title"
      data-print-target="reservation-details"
      className="space-y-4 border-t pt-6 print:border-0 print:pt-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="floor-reservation-details-title" className="font-display text-2xl">{t("preshift.title")}</h2>
          <p className="mt-1 text-sm text-muted-foreground print:hidden">
            {t("preshift.subtitle")}
            {onOpen && ` ${t("preshift.openHint")}`}
          </p>
          <p className="hidden text-sm print:block">
            {longDate(date)} · {displayTime(time)}
          </p>
        </div>
      </div>
      <PreShiftBody venueId={venueId} date={date} time={time} floorTables={floorTables} onOpen={onOpen} />
    </section>
  );
}
