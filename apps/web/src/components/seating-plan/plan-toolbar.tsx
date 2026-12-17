import { ClipboardListIcon, PlusIcon, SparklesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { PlanScreen } from "./use-plan-screen";

/** Adding parties, and asking for tables. */
export function PlanToolbar({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { state, view, suggesting, locked } = screen;
  const { rows, changed, fresh, waiting, needTable } = state;
  return (
    <div className="grid grid-cols-2 items-center gap-2 max-2xs:grid-cols-1 @3xl:flex">
      <Button variant="outline" disabled={locked} onClick={() => view.setDialog("add")}>
        <PlusIcon aria-hidden="true" />
        {t("seating.add")}
      </Button>
      <Button variant="outline" disabled={locked} onClick={() => view.setDialog("list")}>
        <ClipboardListIcon aria-hidden="true" />
        {t("seating.list.add")}
      </Button>
      {/* Asking for tables is about parties: a day without any has no use for it. */}
      {rows.length > 0 && (
        <Button
          // With parties that need a table and nothing done about it yet, this is the next step.
          variant={fresh && changed.length === 0 && waiting + needTable > 0 ? "default" : "secondary"}
          className="@max-3xl:col-span-full @3xl:ml-auto"
          pending={suggesting.suggesting}
          pendingLabel={t("seating.suggesting")}
          disabled={locked || rows.length === 0}
          onClick={() => void suggesting.suggest()}
        >
          <SparklesIcon aria-hidden="true" />
          {t("seating.suggest")}
        </Button>
      )}
    </div>
  );
}
