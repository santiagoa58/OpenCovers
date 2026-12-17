import { useState } from "react";
import { CalendarPlusIcon, CalendarSearchIcon, ClockPlusIcon, UserRoundCheckIcon } from "lucide-react";
import { AddOpeningHoursDialog, NoOpeningHours } from "@/components/no-opening-hours";
import { useNoOpeningHours } from "@/hooks/use-no-opening-hours";
import { NewReservationDialog } from "@/components/reservation/new-reservation-dialog";
import { WalkInDialog } from "@/components/reservation/walk-in-dialog";
import { ChoiceButton } from "@/components/ui/choice-button";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useT } from "@/i18n";
import { nextQuarter, toIsoDate, venueNow } from "@/lib/date";
import { useUrlParam, validTime } from "@/lib/url-state";
import { canEditSetup, useNavigation } from "./navigation";

/**
 * The two things added in the middle of a service, one tap from any screen: a reservation and a walk-in. The
 * reservation starts from the day and time being looked at, and both can be changed in its form. Under them, more
 * quietly: every free time of the day and, for someone who may add them, the opening hours. A venue with no opening
 * hours can book nothing, so there that comes first, with why.
 */
export function QuickAdd({
  venueId,
  timezone,
  open,
  onOpenChange,
}: {
  venueId: string;
  timezone?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const dateParam = useUrlParam("date");
  const timeParam = useUrlParam("time");
  const [adding, setAdding] = useState<{ kind: "reservation" | "walkIn"; date: string; time: string } | null>(null);
  const [addingHours, setAddingHours] = useState(false);
  const nav = useNavigation();
  const noHours = useNoOpeningHours(open ? venueId : null);
  const dayLookedAt = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : undefined;

  function start(kind: "reservation" | "walkIn") {
    const now = new Date();
    const clock = timezone ? venueNow(timezone, now) : { date: toIsoDate(now), time: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}` };
    const date = dayLookedAt ?? clock.date;
    setAdding({ kind, date, time: validTime(timeParam) ? timeParam : nextQuarter(clock.time) });
    onOpenChange(false);
  }

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="sm:max-w-sm">
          <SheetHeader>
            <SheetTitle>{t("layout.add.title")}</SheetTitle>
            <SheetDescription>{t("layout.add.description")}</SheetDescription>
          </SheetHeader>
          <SheetBody className="space-y-3">
            {noHours && <NoOpeningHours venueId={venueId} variant="inline" />}
            <ChoiceButton look="card" icon={CalendarPlusIcon} title={t("floor.plan.addReservation")} hint={t("layout.add.reservationHint")} chevron onClick={() => start("reservation")} />
            <ChoiceButton look="card" icon={UserRoundCheckIcon} title={t("floor.plan.walkInNow")} hint={t("layout.add.walkInHint")} chevron onClick={() => start("walkIn")} />
            {nav?.openFreeTimes && (
              <fieldset aria-label={t("layout.add.moreLabel")} className="min-w-0 space-y-0.5 border-t pt-2">
                <ChoiceButton
                  look="quiet"
                  icon={CalendarSearchIcon}
                  title={t("layout.add.freeTimes")}
                  chevron
                  onClick={() => {
                    onOpenChange(false);
                    nav.openFreeTimes?.({ date: dayLookedAt });
                  }}
                />
                {/* Without any opening hours the note at the top already carries this button. */}
                {canEditSetup(nav.role) && !noHours && (
                  <ChoiceButton
                    look="quiet"
                    icon={ClockPlusIcon}
                    title={t("layout.hours.add")}
                    chevron
                    onClick={() => {
                      onOpenChange(false);
                      setAddingHours(true);
                    }}
                  />
                )}
              </fieldset>
            )}
          </SheetBody>
        </SheetContent>
      </Sheet>
      <NewReservationDialog
        venueId={venueId}
        date={adding?.date ?? ""}
        time={adding?.time ?? ""}
        partySize={2}
        open={adding?.kind === "reservation"}
        onOpenChange={(next) => !next && setAdding(null)}
      />
      <WalkInDialog venueId={venueId} open={adding?.kind === "walkIn"} onOpenChange={(next) => !next && setAdding(null)} />
      <AddOpeningHoursDialog venueId={venueId} open={addingHours} onOpenChange={setAddingHours} />
    </>
  );
}
