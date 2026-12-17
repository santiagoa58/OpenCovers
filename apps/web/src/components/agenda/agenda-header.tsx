import { useState } from "react";
import { CalendarPlusIcon, PrinterIcon } from "lucide-react";
import { DayNav } from "@/components/day-nav";
import { PageHeader } from "@/components/layout/page-header";
import { PrintReservationsDialog } from "@/components/printing/print-reservations-dialog";
import { NewReservationDialog } from "@/components/reservation/new-reservation-dialog";
import { WalkInDialog } from "@/components/reservation/walk-in-dialog";
import { PlanSeatingButton } from "@/components/seating-plan/plan-entry";
import { Button } from "@/components/ui/button";
import { useVenues } from "@/hooks/use-venues";
import { useT } from "@/i18n";
import { longDate, nextQuarter, venueNow } from "@/lib/date";

function clockNow(timezone: string | undefined): string {
  const now = new Date();
  if (timezone) return venueNow(timezone, now).time;
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

/** The agenda's title, its day, and the actions that start something: print, plan seating, a walk-in, a booking. */
export function AgendaHeader({
  venueId,
  date,
  onDateChange,
  readOnly,
}: {
  venueId: string;
  date: string;
  onDateChange: (date: string) => void;
  readOnly: boolean;
}) {
  const t = useT();
  const [walkInOpen, setWalkInOpen] = useState(false);
  // The time a booking taken from the agenda starts from; null while its form is closed.
  const [bookingAt, setBookingAt] = useState<string | null>(null);
  const [printOpen, setPrintOpen] = useState(false);
  const timezone = useVenues().data?.venues.find((venue) => venue.id === venueId)?.timezone;

  return (
    <>
      <PageHeader
        title={t("agenda.title")}
        description={<span className="inline-block first-letter:uppercase max-sm:hidden">{longDate(date)}</span>}
        actions={
          <>
            {/* On a phone the day and Print share one row: Print is its icon there, with its name for a screen reader. */}
            <div className="flex w-full min-w-0 items-center gap-2 max-2xs:flex-wrap sm:w-auto">
              <DayNav date={date} onChange={onDateChange} venueId={venueId} />
              <Button variant="outline" className="shrink-0 max-sm:size-11 max-sm:px-0" onClick={() => setPrintOpen(true)}>
                <PrinterIcon aria-hidden="true" className="size-4" />
                <span className="max-sm:sr-only">{t("preshift.print")}</span>
              </Button>
            </div>
            <PlanSeatingButton date={date} className="max-sm:w-full" />
            {/* A phone and a tablet add from the bottom bar; a wide screen has no bar, so the two actions are here. */}
            <Button variant="outline" className="max-lg:hidden" onClick={() => setWalkInOpen(true)}>
              {t("agenda.walkIn")}
            </Button>
            {!readOnly && (
              <Button className="max-lg:hidden" onClick={() => setBookingAt(nextQuarter(clockNow(timezone)))}>
                <CalendarPlusIcon aria-hidden="true" className="size-4" />
                {t("floor.plan.addReservation")}
              </Button>
            )}
          </>
        }
      />
      {printOpen && (
        <PrintReservationsDialog venueId={venueId} date={date} initialScope="day" onClose={() => setPrintOpen(false)} />
      )}
      <WalkInDialog venueId={venueId} open={walkInOpen} onOpenChange={setWalkInOpen} />
      <NewReservationDialog
        venueId={venueId}
        date={date}
        time={bookingAt ?? ""}
        partySize={2}
        open={bookingAt !== null}
        onOpenChange={(next) => !next && setBookingAt(null)}
      />
    </>
  );
}
