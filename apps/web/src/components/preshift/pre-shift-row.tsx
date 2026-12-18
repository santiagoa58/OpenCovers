import { ChevronRightIcon, StarIcon } from "lucide-react";
import { cn } from "cn";
import { PartySize } from "@/components/form-parts";
import { Pill } from "@/components/pill";
import { AnimatedRow } from "@/components/ui/motion-list";
import { ReservationAnnotations } from "@/components/reservation/reservation-annotations";
import { useT } from "@/i18n";
import { longDate } from "@/lib/date";
import type { PreShiftRow } from "@/lib/pre-shift";
import { useTimeDisplay, useTwelveHour } from "@/lib/time-format";
import { ReconfirmationPill } from "./reconfirmation-pill";

/**
 * One party of the selected time. With `onOpen` the whole row opens the reservation, so it can be seated, moved or
 * edited from this list as it can from a table of the plan; without it (a printed list) the row is only read.
 */
// TODO(phone): The guest contact (the phone number to call), the arrival note and the date are text-xs (12px) and the
// name and contact are truncated, with no way to see the rest short of opening the reservation. Use 14px and let them wrap.
export function PreShiftRowView({
  row,
  selectedDate,
  reservedAtTime,
  onOpen,
}: {
  row: PreShiftRow;
  selectedDate: string;
  reservedAtTime: boolean;
  onOpen?: () => void;
}) {
  const t = useT();
  const { reservation, tableNames, large, commentary } = row;
  const displayTime = useTimeDisplay();
  const twelveHour = useTwelveHour();
  return (
    <AnimatedRow
      data-slot="preshift-row"
      className={cn(
        "relative grid min-h-11 gap-x-3 gap-y-2 border-l-4 border-l-transparent px-4 py-3 md:col-span-full md:grid-cols-subgrid md:items-start md:gap-x-4 print:break-inside-avoid print:py-2",
        // The time stays on one line: "12:30 PM" needs more room than "18:30". From a tablet up the list sets the columns.
        twelveHour ? "grid-cols-[5.5rem_minmax(0,1fr)]" : "grid-cols-[3.5rem_minmax(0,1fr)]",
        large && "border-l-warning",
        // The button on the name covers the row: the row answers the pointer, the press and the keyboard for it.
        onOpen &&
          "pr-11 transition-colors hover:bg-muted/40 has-[[data-row-open]:active]:bg-muted has-[[data-row-open]:focus-visible]:bg-accent/60 has-[[data-row-open]:focus-visible]:ring-[3px] has-[[data-row-open]:focus-visible]:ring-ring/50 has-[[data-row-open]:focus-visible]:ring-inset print:pr-4",
      )}
    >
      <div>
        <div className="font-display text-xl whitespace-nowrap tabular-nums">{displayTime(reservation.time)}</div>
        {reservation.date !== selectedDate && (
          <p className="text-xs text-muted-foreground">{longDate(reservation.date)}</p>
        )}
      </div>
      <div className="min-w-0">
        {onOpen ? (
          <button
            type="button"
            data-row-open=""
            onClick={onOpen}
            aria-label={t("agenda.openReservation", { time: displayTime(reservation.time), name: reservation.guest.name || t("agenda.rowGuestless") })}
            className="block max-w-full truncate text-left font-medium outline-none after:absolute after:inset-0 after:content-['']"
          >
            {reservation.guest.name || "—"}
          </button>
        ) : (
          <div className="truncate font-medium">{reservation.guest.name || "—"}</div>
        )}
        <div className="text-xs text-muted-foreground">
          {t(reservedAtTime ? "preshift.reservedAtTime" : "preshift.arrivingInSlot")}
        </div>
        {reservation.guest.contact && (
          <div className="truncate text-xs text-muted-foreground">{reservation.guest.contact}</div>
        )}
      </div>
      <div className={cn("col-span-2 col-start-1 flex flex-wrap items-center gap-x-4 gap-y-2 md:contents", twelveHour ? "pl-[calc(5.5rem+0.75rem)]" : "pl-[calc(3.5rem+0.75rem)]")}>
        <div>
          {large ? (
            <Pill tone="warning" className="tabular-nums">
              {t("preshift.large", { count: reservation.partySize })}
            </Pill>
          ) : (
            <PartySize count={reservation.partySize} className="text-sm" />
          )}
        </div>
        <div className="text-sm">
          {tableNames.length > 0 ? (
            tableNames.join(", ")
          ) : (
            <Pill tone="danger">{t("preshift.unassigned")}</Pill>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-2 md:basis-auto">
          <div className="flex flex-wrap items-center gap-2">
            <span data-slot="reconfirmation">
              <ReconfirmationPill value={reservation.reconfirmation} />
            </span>
            {reservation.rating ? (
              <span className="inline-flex items-center gap-1 text-sm tabular-nums">
                <StarIcon className="size-3.5" aria-hidden="true" />
                <span className="sr-only">{t("preshift.rating", { rating: reservation.rating })}</span>
                <span aria-hidden="true">{reservation.rating}</span>
              </span>
            ) : null}
          </div>
          <ReservationAnnotations commentary={commentary} />
        </div>
      </div>
      {onOpen && (
        <ChevronRightIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground print:hidden" />
      )}
    </AnimatedRow>
  );
}

