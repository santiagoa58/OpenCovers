import { useState } from "react";
import { CalendarPlusIcon, ChevronRightIcon, UserRoundCheckIcon } from "lucide-react";
import { NewReservationDialog } from "@/components/reservation/new-reservation-dialog";
import { WalkInDialog } from "@/components/reservation/walk-in-dialog";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useT } from "@/i18n";
import { toIsoDate, venueNow } from "@/lib/date";
import { useUrlParam, validTime } from "@/lib/url-state";

const CHOICE =
  "flex w-full items-center gap-4 rounded-2xl border bg-card p-4 text-left max-xs:gap-3 max-2xs:p-3 outline-none transition-[background-color,transform] hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.98]";

/** The next quarter of an hour, the time a booking taken now most often starts from. */
function nextQuarter(time: string): string {
  const total = Math.min(23 * 60 + 45, Math.ceil((Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + 1) / 15) * 15);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * The two things added in the middle of a service, one tap from any screen: a reservation and a walk-in. The
 * reservation starts from the day and time being looked at, and both can be changed in its form.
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

  function start(kind: "reservation" | "walkIn") {
    const now = new Date();
    const clock = timezone ? venueNow(timezone, now) : { date: toIsoDate(now), time: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}` };
    const date = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : clock.date;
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
            <button type="button" className={CHOICE} onClick={() => start("reservation")}>
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-primary max-2xs:hidden">
                <CalendarPlusIcon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 break-words">
                <span className="block font-semibold">{t("floor.plan.addReservation")}</span>
                <span className="block text-sm text-muted-foreground">{t("layout.add.reservationHint")}</span>
              </span>
              <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground max-xs:hidden" aria-hidden="true" />
            </button>
            <button type="button" className={CHOICE} onClick={() => start("walkIn")}>
              <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-primary max-2xs:hidden">
                <UserRoundCheckIcon className="size-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 break-words">
                <span className="block font-semibold">{t("floor.plan.walkInNow")}</span>
                <span className="block text-sm text-muted-foreground">{t("layout.add.walkInHint")}</span>
              </span>
              <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground max-xs:hidden" aria-hidden="true" />
            </button>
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
    </>
  );
}
