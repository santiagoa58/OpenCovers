import { useState } from "react";
import { CalendarPlusIcon, CalendarSearchIcon, ChevronRightIcon, ClockPlusIcon, UserRoundCheckIcon } from "lucide-react";
import { AddOpeningHoursDialog, NoOpeningHours, useNoOpeningHours } from "@/components/no-opening-hours";
import { NewReservationDialog } from "@/components/reservation/new-reservation-dialog";
import { WalkInDialog } from "@/components/reservation/walk-in-dialog";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useT } from "@/i18n";
import { nextQuarter, toIsoDate, venueNow } from "@/lib/date";
import { useUrlParam, validTime } from "@/lib/url-state";
import { canAddOpeningHours, useNavigation } from "./navigation";

const CHOICE =
  "flex w-full items-center gap-4 rounded-2xl border bg-card p-4 text-left max-xs:gap-3 max-2xs:p-3 outline-none transition-[background-color,transform] hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.98]";

/** A quieter choice under the two main ones: one line, still a full-width target for the thumb. */
const ROW =
  "flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium outline-none transition-[background-color,transform] hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.98]";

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
            <button type="button" className={CHOICE} onClick={() => start("reservation")}>
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-tint max-2xs:hidden">
                <CalendarPlusIcon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 break-words">
                <span className="block font-semibold">{t("floor.plan.addReservation")}</span>
                <span className="block text-sm text-muted-foreground">{t("layout.add.reservationHint")}</span>
              </span>
              <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground max-xs:hidden" aria-hidden="true" />
            </button>
            <button type="button" className={CHOICE} onClick={() => start("walkIn")}>
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-tint max-2xs:hidden">
                <UserRoundCheckIcon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 break-words">
                <span className="block font-semibold">{t("floor.plan.walkInNow")}</span>
                <span className="block text-sm text-muted-foreground">{t("layout.add.walkInHint")}</span>
              </span>
              <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground max-xs:hidden" aria-hidden="true" />
            </button>
            {nav?.openFreeTimes && (
              <fieldset aria-label={t("layout.add.moreLabel")} className="min-w-0 space-y-0.5 border-t pt-2">
                <button
                  type="button"
                  className={ROW}
                  onClick={() => {
                    onOpenChange(false);
                    nav.openFreeTimes?.({ date: dayLookedAt });
                  }}
                >
                  <CalendarSearchIcon className="size-[1.125rem] shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 break-words">{t("layout.add.freeTimes")}</span>
                  <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
                {/* Without any opening hours the note at the top already carries this button. */}
                {canAddOpeningHours(nav.role) && !noHours && (
                  <button
                    type="button"
                    className={ROW}
                    onClick={() => {
                      onOpenChange(false);
                      setAddingHours(true);
                    }}
                  >
                    <ClockPlusIcon className="size-[1.125rem] shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1 break-words">{t("layout.hours.add")}</span>
                    <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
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
