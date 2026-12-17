import { useState } from "react";
import { PlusIcon, PrinterIcon, UserRoundCheckIcon } from "lucide-react";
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

/** The agenda's title and the actions that start something (a booking, a walk-in, a seating plan, printing), then its day. */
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
      <div className="space-y-4">
        <PageHeader
          title={t("agenda.title")}
          inline
          description={<span className="inline-block first-letter:uppercase max-sm:hidden">{longDate(date)}</span>}
          actions={
            <>
              {/* A phone and a tablet add from the bottom bar; a wide screen has no bar, so the two actions are here. */}
              {!readOnly && (
                <Button className="max-lg:hidden" onClick={() => setBookingAt(nextQuarter(clockNow(timezone)))}>
                  <PlusIcon aria-hidden="true" className="size-4" />
                  {t("floor.plan.addReservation")}
                </Button>
              )}
              <Button variant="outline" className="max-lg:hidden" onClick={() => setWalkInOpen(true)}>
                <UserRoundCheckIcon aria-hidden="true" className="size-4" />
                {t("agenda.walkIn")}
              </Button>
              <PlanSeatingButton date={date} />
              {/* On a phone Print is its icon, with its name for a screen reader. */}
              <Button variant="outline" className="shrink-0 max-sm:size-11 max-sm:px-0" onClick={() => setPrintOpen(true)}>
                <PrinterIcon aria-hidden="true" className="size-4" />
                <span className="max-sm:sr-only">{t("preshift.print")}</span>
              </Button>
            </>
          }
        />
        {/* The day has a row of its own, as on the floor: the date and its arrows never share a line with the actions. */}
        <div className="flex min-w-0 items-center gap-2 max-2xs:flex-wrap">
          <DayNav date={date} onChange={onDateChange} venueId={venueId} />
        </div>
      </div>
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
