import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StickyFooter } from "@/components/form-parts";
import { useT } from "@/i18n";
import { longDate } from "@/lib/date";
import { useTimeDisplay } from "@/lib/time-format";
import { GuestSection } from "./new-reservation-guest";
import { bookingFixLabels, holdTime } from "./new-reservation-model";
import { TableSection } from "./new-reservation-table";
import { WhenSection } from "./new-reservation-when";
import { RefusalAlert } from "./refusal-alert";
import { type NewReservation, useNewReservation } from "./use-new-reservation";

interface NewReservationDialogProps {
  venueId: string;
  date: string;
  time: string;
  partySize: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Preselected when opening from a specific Floor plan table. */
  initialTableId?: string;
  /** The same for a table that is joined with others: all of them. */
  initialTableIds?: string[];
  /** Offer the way to every free time of the day. Off on that screen itself. */
  freeTimesLink?: boolean;
}

/**
 * A booking, in the order a host takes it on the phone: when and for how many, which table, then who. The engine
 * picks the table unless the host wants a particular one, so the shortest path is a time, a size and "Book table".
 *
 * A booking that is not made says so inside the form, right above its buttons: what stopped it and the way out
 * (`InlineAlert`). It stays until the host changes something, so it cannot be missed the way a passing toast can.
 * The buttons can be out of sight in a long form, so the alert is brought into view each time one arrives.
 */
export function NewReservationDialog({
  venueId,
  date,
  time,
  partySize,
  open,
  onOpenChange,
  initialTableId,
  initialTableIds = initialTableId ? [initialTableId] : [],
  freeTimesLink = true,
}: NewReservationDialogProps) {
  const t = useT();
  const booking = useNewReservation({ venueId, date, time, partySize, open, onOpenChange, initialTableIds });
  const { draft, facts } = booking;
  const { isSubmitting } = draft.form.formState;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="gap-5 sm:max-w-xl"
        // The first field is the date: focusing it on open would pop a phone's date picker before the form is read.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("reservation.new.title")}</DialogTitle>
          <BookingSummary booking={booking} />
        </DialogHeader>

        <form ref={booking.formRef} onSubmit={booking.submit} noValidate className="space-y-4">
          <WhenSection booking={booking} venueId={venueId} freeTimesLink={freeTimesLink} onClose={() => onOpenChange(false)} />
          <TableSection booking={booking} />
          <GuestSection booking={booking} />
          {draft.refusal && <RefusalAlert refusal={draft.refusal} labels={bookingFixLabels(draft.refusal)} onFix={booking.fix} />}

          <StickyFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            {/* Without any opening hours nothing can be booked: the note in "When" says so and how to add them. */}
            <Button type="submit" pending={isSubmitting} pendingLabel={t("reservation.new.creating")} disabled={facts.closedDay && booking.noHours} className="sm:min-w-36">
              {t("reservation.new.create")}
            </Button>
          </StickyFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The day, the time, the party and how long the table is held. */
function BookingSummary({ booking }: { booking: NewReservation }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const { date, time } = booking.draft;
  return (
    <DialogDescription data-testid="reservation-summary">
      <span className="first-letter:uppercase">
        {t("reservation.new.description", { date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? longDate(date) : date, time: displayTime(time) })}
      </span>
      {booking.facts.validParty && ` · ${booking.guests}`}
      {` · ${t("reservation.new.held", { time: holdTime(booking.facts.duration) })}`}
    </DialogDescription>
  );
}
