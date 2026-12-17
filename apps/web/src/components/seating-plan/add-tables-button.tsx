import { useEffect, useRef } from "react";
import { canEditSetup, useNavigation } from "@/components/layout/navigation";
import { TableFormDialog } from "@/components/setup/table-form-dialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { PlanScreen } from "./use-plan-screen";
import { useDayTables } from "./use-day-tables";

/** Opens the table form over the plan, for those who may change the room. */
export function AddTablesButton({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const nav = useNavigation();
  if (!canEditSetup(nav?.role)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" className="min-h-11 sm:min-h-8" onClick={() => screen.view.setDialog("tables")}>
        {t("seating.suggestion.addTables")}
      </Button>
      <Button size="sm" variant="ghost" className="min-h-11 sm:min-h-8" onClick={() => screen.view.setDialog("table")}>
        {t("seating.tables.change")}
      </Button>
    </div>
  );
}

/**
 * Tables added without leaving the plan, for this day only or kept in the room (the form asks, and offers the day
 * first). Kept, they join the restaurant's tables, as in Setup; the plan's unsaved work stays as
 * it is (it is kept in the seating store), and once new tables are in, the parties are seated again.
 */
export function AddTablesDialog({ screen }: { screen: PlanScreen }) {
  const { view, venueId, state, suggesting, date } = screen;
  const day = useDayTables(venueId, date);
  const open = view.dialog === "tables";
  // How many tables there were when the dialog opened: more after it closed means tables were added.
  const before = useRef<number | null>(null);
  const count = state.tables.length;
  if (open && before.current === null) before.current = count;
  const { suggestNext } = suggesting;
  useEffect(() => {
    if (open || before.current === null) return;
    const added = count > before.current;
    before.current = null;
    if (added) suggestNext();
  }, [open, count, suggestNext]);
  return (
    <TableFormDialog
      venueId={venueId}
      open={open}
      onOpenChange={(next) => view.setDialog(next ? "tables" : null)}
      initial={null}
      onlyOn={{ date, add: day.addOnDate }}
    />
  );
}
