import { cn } from "cn";
import { AnimatedRow } from "@/components/ui/motion-list";
import { useT } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";
import { RowControls, RowDetails, RowGuest, type RowHandlers } from "./reservation-row-parts";

export function ReservationRow({
  reservation,
  tableNames,
  onAssign,
  onCancel,
  onStatus,
  onEdit,
  onTrace,
  onDelete,
  onOpen,
  needsNewTable = false,
  readOnly = false,
}: RowHandlers & {
  reservation: Reservation;
  tableNames: Map<string, string>;
  /** Opens the reservation panel: the whole row is its target. */
  onOpen: () => void;
  /** The floor layout on at its time does not offer its tables. */
  needsNewTable?: boolean;
  readOnly?: boolean;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const finished = reservation.status === "cancelled" || reservation.status === "no_show";
  const guestLabel = reservation.guest.name || t("agenda.rowGuestless");

  return (
    <AnimatedRow
      data-slot="reservation-row"
      className={cn(
        // Narrow in text terms: the time and the actions share the first line and the name gets a whole line under it.
        // The one-line table layout depends on the width of the list, not of the window: a sidebar or the assistant
        // beside the agenda takes room the window still has.
        "relative grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 max-xs:grid-cols-[minmax(0,1fr)_auto] transition-colors hover:bg-muted/40 has-[[data-row-open]:active]:bg-muted has-[[data-row-open]:focus-visible]:bg-accent/60 @4xl/agenda:grid-cols-[4rem_minmax(10rem,1fr)_4.5rem_9rem_8rem_9.5rem] @4xl/agenda:gap-x-4",
        finished && "text-muted-foreground",
      )}
    >
      <div className="font-display text-xl tabular-nums">{displayTime(reservation.time)}</div>
      <RowGuest reservation={reservation} guestLabel={guestLabel} onOpen={onOpen} />
      <RowControls
        reservation={reservation}
        guestLabel={guestLabel}
        readOnly={readOnly}
        handlers={{ onAssign, onCancel, onStatus, onEdit, onTrace, onDelete }}
      />
      <RowDetails
        reservation={reservation}
        guestLabel={guestLabel}
        tableNames={tableNames}
        needsNewTable={needsNewTable}
        readOnly={readOnly}
        onAssign={onAssign}
      />
    </AnimatedRow>
  );
}
