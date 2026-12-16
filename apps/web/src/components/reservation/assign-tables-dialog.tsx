import { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { InlineAlert } from "@/components/inline-alert";
import { FormSection, StickyFooter } from "@/components/form-parts";
import { TablePicker } from "@/components/reservation/table-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import { api, type Reservation } from "@/lib/api";
import { seatsOf, tableChoices, unavailableChosen } from "@/lib/table-choices";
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

  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    setSelected(reservation?.tables ?? []);
    setFailure(null);
  }, [reservation]);

  // Who holds each table during this party's visit, so a table that is taken says so before it is chosen.
  const availability = useQuery({
    queryKey: ["table-availability", venueId, reservation?.date, reservation?.time, reservation?.partySize],
    queryFn: () => api.getTableAvailability(venueId, reservation?.date ?? "", reservation?.time ?? "", reservation?.partySize ?? 1),
    enabled: reservation !== null,
  });

  const partySize = reservation?.partySize ?? 0;
  const own = reservation?.tables ?? [];
  const keeps = reservation?.status === "seated" ? own : [];
  const choices = tableChoices(tables, availability.data?.tables, selected, keeps);
  const blocked = unavailableChosen(choices, selected, keeps).length > 0;
  const tooSmall = selected.length > 0 && partySize > seatsOf(choices, selected);
  const ready = selected.length > 0 && !tooSmall && !blocked;

  async function onSave() {
    if (!reservation || !ready) return;
    setFailure(null);
    if (await actions.setTables(reservation, selected, { onError: setFailure })) onOpenChange(false);
  }

  return (
    <Dialog open={reservation !== null} onOpenChange={onOpenChange}>
      <DialogContent
        className="gap-5 sm:max-w-xl"
        // Nothing is focused for the person on open: a ring on the first table reads as a table already chosen.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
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

        <FormSection title={t("reservation.tables")} titleId={labelId}>
          <TablePicker
            tables={tables}
            selected={selected}
            onChange={(next) => {
              setSelected(next);
              setFailure(null);
            }}
            partySize={partySize}
            availability={availability.data?.tables}
            ownTables={own}
            keeps={keeps}
            labelledBy={labelId}
            disabled={actions.pending}
          />
        </FormSection>

        {failure && <InlineAlert reveal>{failure}</InlineAlert>}

        <StickyFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
          <Button type="button" className="sm:min-w-36" disabled={actions.pending || !ready} onClick={() => void onSave()}>
            {actions.pending ? t("common.saving") : t("reservation.assign.save")}
          </Button>
        </StickyFooter>
      </DialogContent>
    </Dialog>
  );
}
