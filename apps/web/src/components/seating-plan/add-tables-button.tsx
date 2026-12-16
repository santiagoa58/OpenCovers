import { useEffect, useRef } from "react";
import { canEditSetup, useNavigation } from "@/components/layout/navigation";
import { TableFormDialog } from "@/components/setup/table-form-dialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { PlanScreen } from "./use-plan-screen";

/** Opens the table form over the plan, for those who may change the room. */
export function AddTablesButton({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const nav = useNavigation();
  if (!canEditSetup(nav?.role)) return null;
  return (
    <Button size="sm" variant="outline" className="min-h-11 sm:min-h-8" onClick={() => screen.view.setDialog("tables")}>
      {t("seating.suggestion.addTables")}
    </Button>
  );
}

/**
 * Tables added without leaving the plan. They join the restaurant's tables, as in Setup; the plan's unsaved work stays as
 * it is (it is kept in the seating store), and once new tables are in, the parties are seated again.
 */
export function AddTablesDialog({ screen }: { screen: PlanScreen }) {
  const { view, venueId, state, suggesting } = screen;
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
  return <TableFormDialog venueId={venueId} open={open} onOpenChange={(next) => view.setDialog(next ? "tables" : null)} initial={null} />;
}
