import { useEffect, useId, useState } from "react";
import { TablePicker, seatsOf } from "@/components/reservation/table-picker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";

export function AssignTablesDialog({
  venueId,
  reservation,
  onOpenChange,
}: {
  venueId: string;
  reservation: Reservation | null;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const actions = useReservationActions(venueId);
  const labelId = useId();
  const { data } = useTables(venueId);
  const tables = data?.tables ?? [];
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    setSelected(reservation?.tables ?? []);
  }, [reservation]);

  const partySize = reservation?.partySize ?? 0;
  const tooSmall = selected.length > 0 && partySize > seatsOf(tables, selected);

  async function onSave() {
    if (!reservation || selected.length === 0 || tooSmall) return;
    if (await actions.setTables(reservation, selected)) onOpenChange(false);
  }

  return (
    <Dialog open={reservation !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("reservation.assign.title")}</DialogTitle>
          <DialogDescription>
            {reservation
              ? reservation.guest.name
                ? t("reservation.assign.summaryNamed", {
                    time: displayTime(reservation.time),
                    count: reservation.partySize,
                    name: reservation.guest.name,
                  })
                : t("reservation.assign.summary", { time: displayTime(reservation.time), count: reservation.partySize })
              : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label id={labelId}>{t("reservation.tables")}</Label>
          <TablePicker
            tables={tables}
            selected={selected}
            onChange={setSelected}
            partySize={partySize}
            labelledBy={labelId}
            disabled={actions.pending}
          />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
          <Button type="button" disabled={actions.pending || selected.length === 0} onClick={() => void onSave()}>
            {actions.pending ? t("common.saving") : t("reservation.assign.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
