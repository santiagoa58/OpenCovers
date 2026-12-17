import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";

/** Asks before cancelling: the cancel then waits a few seconds with Undo, and is final once it is sent. */
export function CancelReservationDialog({
  reservation,
  pending,
  onConfirm,
  onClose,
}: {
  reservation: Reservation | null;
  pending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <Dialog open={reservation !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("reservation.cancel.title")}</DialogTitle>
          <DialogDescription>
            {reservation && <CancelSummary reservation={reservation} />}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            {t("reservation.cancel.keep")}
          </Button>
          <Button type="button" variant="destructive" onClick={onConfirm} pending={pending} pendingLabel={t("reservation.cancel.cancelling")}>
            {t("reservation.cancel.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Which booking is about to be cancelled: the time and the party, with the name when there is one. */
function CancelSummary({ reservation }: { reservation: Reservation }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const time = displayTime(reservation.time);
  if (!reservation.guest.name) {
    return <>{t("reservation.cancel.descriptionUnnamed", { time, count: reservation.partySize })}</>;
  }
  return <>{t("reservation.cancel.description", { time, count: reservation.partySize, name: reservation.guest.name })}</>;
}
