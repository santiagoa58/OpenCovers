import { focusFirstError } from "@/lib/focus-first-error";
import { InlineAlert } from "@/components/inline-alert";
import { TableScopeField } from "@/components/table-scope-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useT } from "@/i18n";
import type { Table } from "@/lib/api";
import { longDate } from "@/lib/date";
import { type ChangeTable, useChangeTable } from "./use-change-table";
import { type DayTables, useDayTables } from "./use-day-tables";
import type { PlanScreen } from "./use-plan-screen";

/** What is done to the table that was picked: opened again, with how long, or given other seats. */
function WhatToDo({ change, day, date }: { change: ChangeTable; day: DayTables; date: string }) {
  const t = useT();
  const { picked, closed, seats, setSeats, seatsOk, scope, setScope } = change;
  if (!picked) return null;
  if (closed && day.layoutName === null) return <p className="text-sm text-muted-foreground">{t("seating.tables.closedHint", { date: longDate(date) })}</p>;
  if (closed) {
    return (
      <TableScopeField
        date={date}
        value={scope}
        onChange={setScope}
        keepLabel={t("seating.tables.keepOpen")}
        keepHint={t("seating.tables.keepOpenHint", { name: day.layoutName ?? "" })}
      />
    );
  }
  return (
    <div className="space-y-2">
      <Label htmlFor="change-table-seats">{t("setup.table.seats")}</Label>
      <Input id="change-table-seats" name="seats" inputMode="numeric" value={seats} aria-invalid={!seatsOk} aria-describedby="change-table-seats-help" onChange={(event) => setSeats(event.target.value)} />
      <p id="change-table-seats-help" className="text-sm text-muted-foreground">{seatsOk ? t("seating.tables.seatsHint") : t("setup.table.seatsMin")}</p>
    </div>
  );
}

function ChangeTableForm({ screen, tables, onClose }: { screen: PlanScreen; tables: Table[]; onClose: () => void }) {
  const t = useT();
  const { venueId, date, suggesting } = screen;
  const day = useDayTables(venueId, date);
  const change = useChangeTable(venueId, tables, day, () => {
    onClose();
    // The parties are seated again, as when tables are added; the plan's unsaved work stays as it is.
    suggesting.suggestNext();
  });
  const { picked, closed, seatsOk } = change;
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (picked && !closed && !seatsOk) focusFirstError(event.currentTarget);
        void change.submit();
      }}
    >
      <div className="space-y-2">
        <Label htmlFor="change-table">{t("seating.tables.which")}</Label>
        <NativeSelect id="change-table" value={picked?.id ?? ""} onChange={(event) => change.pick(event.target.value)}>
          {tables.map((table) => (
            <option key={table.id} value={table.id}>
              {day.closed.includes(table.id) ? t("seating.tables.closedOption", { name: table.name }) : table.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <WhatToDo change={change} day={day} date={date} />
      {change.failure && <InlineAlert reveal={change.failure}>{change.failure}</InlineAlert>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" pending={change.saving} pendingLabel={t("common.saving")} disabled={!picked}>
          {closed ? t("seating.tables.reopen", { name: picked?.name ?? "" }) : t("seating.tables.saveSeats")}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Opening a table that a layout closes on this day, or giving a table other seats, without leaving the plan. */
export function ChangeTableDialog({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { view, state } = screen;
  const tables = state.tables.filter((table) => !table.layoutOnly);
  const close = () => view.setDialog(null);
  return (
    <Dialog open={view.dialog === "table"} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("seating.tables.changeTitle")}</DialogTitle>
          <DialogDescription>{t("seating.tables.changeDescription", { date: longDate(screen.date) })}</DialogDescription>
        </DialogHeader>
        {view.dialog === "table" && <ChangeTableForm screen={screen} tables={tables} onClose={close} />}
      </DialogContent>
    </Dialog>
  );
}
