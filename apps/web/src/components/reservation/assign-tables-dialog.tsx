import { useId } from "react";
import { InlineAlert } from "@/components/inline-alert";
import { FormSection, StickyFooter } from "@/components/form-parts";
import { TablePicker } from "@/components/reservation/table-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";
import { useAssignTables } from "./use-assign-tables";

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
  const labelId = useId();
  const form = useAssignTables(venueId, reservation, () => onOpenChange(false));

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
          <DialogDescription>{reservation && <AssignSummary reservation={reservation} />}</DialogDescription>
        </DialogHeader>

        <FormSection title={t("reservation.tables")} titleId={labelId}>
          <TablePicker
            tables={form.tables}
            selected={form.selected}
            onChange={form.choose}
            partySize={form.partySize}
            availability={form.availability}
            ownTables={form.own}
            keeps={form.keeps}
            labelledBy={labelId}
            disabled={form.pending}
          />
        </FormSection>

        {form.failure && <InlineAlert reveal>{form.failure}</InlineAlert>}

        <StickyFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
          <Button type="button" className="sm:min-w-36" pending={form.pending} pendingLabel={t("common.saving")} disabled={!form.ready} onClick={() => void form.save()}>
            {t("reservation.assign.save")}
          </Button>
        </StickyFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Who the tables are for: the time and the party, with the name when there is one. */
function AssignSummary({ reservation }: { reservation: Reservation }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const time = displayTime(reservation.time);
  if (!reservation.guest.name) return <>{t("reservation.assign.summary", { time, count: reservation.partySize })}</>;
  return <>{t("reservation.assign.summaryNamed", { time, count: reservation.partySize, name: reservation.guest.name })}</>;
}
