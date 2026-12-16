import { CalendarSearchIcon } from "lucide-react";
import { useNavigation } from "@/components/layout/navigation";
import { NoOpeningHours } from "@/components/no-opening-hours";
import { TimeField } from "@/components/time-field";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Label } from "@/components/ui/label";
import { FieldMessage, FormSection } from "@/components/form-parts";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { timeOptions } from "@/components/reservation/time-options";
import { useT } from "@/i18n";
import { useTimeDisplay } from "@/lib/time-format";
import type { NewReservation } from "./use-new-reservation";

/** The day, the time and how many: the first thing a host takes down on the phone. */
export function WhenSection({
  booking,
  venueId,
  freeTimesLink,
  onClose,
}: {
  booking: NewReservation;
  venueId: string;
  freeTimesLink: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const nav = useNavigation();
  const { draft, facts } = booking;
  const { date, partySize } = draft;
  const seeFreeTimes = nav?.openFreeTimes;
  return (
    <FormSection
      title={t("reservation.section.when")}
      aside={
        // The whole day at a glance, for a host who is looking for a time more than entering one.
        freeTimesLink && seeFreeTimes && !facts.closedDay && (
          <Button
            type="button"
            variant="link"
            size="sm"
            className="-my-2.5 h-auto min-h-11 px-0 has-[>svg]:px-0 sm:-my-1 sm:min-h-8"
            onClick={() => {
              onClose();
              seeFreeTimes({ date, partySize: facts.validParty ? partySize : undefined });
            }}
          >
            <CalendarSearchIcon aria-hidden="true" />
            {t("reservation.new.seeFreeTimes")}
          </Button>
        )
      }
    >
      <DayAndTime booking={booking} />
      <TimeNotes booking={booking} venueId={venueId} />
      <div className="space-y-1.5" data-fix="party">
        <span className="block text-sm leading-none font-medium">{t("reservation.partySize")}</span>
        <PartySizeField
          id="party-size"
          label={t("reservation.partySize")}
          value={partySize}
          invalid={Boolean(booking.partyError)}
          onChange={booking.changeParty}
        />
        {booking.partyError && <FieldMessage>{booking.partyError}</FieldMessage>}
      </div>
    </FormSection>
  );
}

function DayAndTime({ booking }: { booking: NewReservation }) {
  const t = useT();
  const { draft, facts } = booking;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 max-xs:grid-cols-1">
      <div className="space-y-1.5">
        <Label htmlFor="reservation-date">{t("floor.date")}</Label>
        <DateField id="reservation-date" label={t("floor.date")} value={draft.date} onChange={draft.setDate} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="reservation-time">{t("floor.time")}</Label>
        <TimeField
          id="reservation-time"
          label={t("floor.time")}
          value={draft.time}
          onChange={draft.setTime}
          options={facts.slots && !facts.closedDay ? timeOptions(facts.slots, t("reservation.time.full")) : undefined}
          step={facts.config?.slotIntervalMinutes || 15}
          className="w-[8.75rem] sm:w-40"
        />
      </div>
    </div>
  );
}

/** What is wrong with the time chosen: no opening hours, outside them, or full, with the nearest time that is free. */
function TimeNotes({ booking, venueId }: { booking: NewReservation; venueId: string }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const { draft, facts } = booking;
  const { time } = draft;
  const { slot, nearest } = facts;
  return (
    <>
      {/* Nothing opens on this day, or the venue has no opening hours at all: say which, with the way to add them. */}
      {facts.closedDay && <NoOpeningHours venueId={venueId} scope={booking.noHours ? "venue" : "day"} variant="inline" />}
      {facts.offHours && <FieldMessage tone="warning">{t("reservation.time.offHours", { time: displayTime(time) })}</FieldMessage>}
      {slot && !slot.available && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <FieldMessage tone="warning">{t("reservation.time.fullFor", { time: displayTime(time), guests: booking.guests })}</FieldMessage>
          {nearest && (
            <Button type="button" variant="outline" size="sm" onClick={() => draft.setTime(nearest)}>
              {t("reservation.time.useNearest", { time: displayTime(nearest) })}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
