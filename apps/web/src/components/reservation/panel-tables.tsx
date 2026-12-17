import { useId } from "react";
import { ArrowRightLeftIcon } from "lucide-react";
import { FormSection, Seats } from "@/components/form-parts";
import { InlineAlert } from "@/components/inline-alert";
import { TablePicker } from "@/components/reservation/table-picker";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { Reservation } from "@/lib/api";
import type { ChosenTables, PanelActions } from "./use-panel-tables";

/** The tables of the reservation: a picker while they can change, the list of them otherwise. */
export function PanelTables({
  reservation: r,
  chosen,
  panel,
  readOnly,
  onMoveOnFloor,
}: {
  reservation: Reservation;
  chosen: ChosenTables;
  panel: PanelActions;
  readOnly: boolean;
  onMoveOnFloor?: (reservation: Reservation) => void;
}) {
  const t = useT();
  const titleId = useId();
  const canChange = chosen.active && !readOnly;
  return (
    <FormSection
      title={t("reservation.tables")}
      titleId={titleId}
      className="first:border-t first:pt-4"
      aside={
        canChange && onMoveOnFloor && chosen.saved.length > 0 ? (
          <Button variant="ghost" size="sm" className="-my-1.5" onClick={() => onMoveOnFloor(r)}>
            <ArrowRightLeftIcon />
            {t("reservation.panel.moveOnFloor")}
          </Button>
        ) : undefined
      }
    >
      {canChange ? (
        <TableEditor reservation={r} chosen={chosen} panel={panel} labelledBy={titleId} />
      ) : (
        <SavedTables chosen={chosen} />
      )}
    </FormSection>
  );
}

function TableEditor({ reservation: r, chosen, panel, labelledBy }: { reservation: Reservation; chosen: ChosenTables; panel: PanelActions; labelledBy: string }) {
  const t = useT();
  return (
    <>
      <TablePicker
        tables={chosen.tables}
        selected={chosen.selected}
        onChange={panel.choose}
        partySize={r.partySize}
        availability={chosen.availability}
        ownTables={chosen.saved}
        keeps={chosen.keeps}
        labelledBy={labelledBy}
        disabled={panel.pending}
      />
      {panel.failure?.at === "tables" && <InlineAlert reveal>{panel.failure.message}</InlineAlert>}
      {chosen.dirty && (
        <div className="flex flex-wrap gap-2 rounded-xl border border-tint/30 bg-accent/60 p-2">
          <Button variant="outline" className="flex-1 border-tint/40 bg-card font-semibold" pending={panel.pending} pendingLabel={t("common.saving")} disabled={!chosen.ready} onClick={() => void panel.saveTables()}>
            {t("reservation.assign.save")}
          </Button>
          <Button variant="ghost" disabled={panel.pending} onClick={() => panel.choose(chosen.saved)}>
            {t("reservation.panel.resetTables")}
          </Button>
        </div>
      )}
    </>
  );
}

function SavedTables({ chosen }: { chosen: ChosenTables }) {
  const t = useT();
  if (chosen.saved.length === 0) return <p className="text-sm text-muted-foreground">{t("reservation.panel.noTable")}</p>;
  return (
    <ul className="flex flex-wrap gap-2">
      {chosen.saved.map((id) => {
        const table = chosen.tables.find((item) => item.id === id);
        return (
          <li key={id} className="inline-flex items-center gap-2.5 rounded-lg border bg-card px-3 py-1.5 text-sm font-semibold">
            {table?.name ?? id}
            {table && <Seats count={table.seats} className="font-normal text-muted-foreground" />}
          </li>
        );
      })}
    </ul>
  );
}
