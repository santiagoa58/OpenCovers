import { ClipboardListIcon, PlusIcon, SparklesIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useT } from "@/i18n";
import type { SeatFirst } from "@/lib/api";
import { useSeatingStore } from "@/stores/seating-store";
import type { PlanScreen } from "./use-plan-screen";

const SEAT_FIRST: SeatFirst[] = ["biggest_groups", "most_guests", "most_parties"];

/** Who goes first is a question of tonight, so it is asked where tables are suggested and not in Settings. */
function SeatFirstField({ planKey, value, disabled }: { planKey: string; value: SeatFirst; disabled: boolean }) {
  const t = useT();
  return (
    <div className="col-span-full flex flex-wrap items-center justify-between gap-2 @3xl:ml-auto @3xl:flex-nowrap">
      <Label htmlFor="seat-first" className="shrink-0">
        {t("seating.seatFirst")}
      </Label>
      <NativeSelect
        id="seat-first"
        className="w-auto min-w-40"
        disabled={disabled}
        value={value}
        onChange={(event) => useSeatingStore.getState().setSeatFirst(planKey, event.target.value as SeatFirst)}
      >
        {SEAT_FIRST.map((choice) => (
          <option key={choice} value={choice}>
            {t(`seating.seatFirst.${choice}`)}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

/** Adding parties, and asking for tables. */
export function PlanToolbar({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { state, view, suggesting, locked } = screen;
  const { key, entry, rows, changed, fresh, waiting, needTable } = state;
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
      {/* Who goes first and asking for tables are about parties: a day without any has neither. */}
      {rows.length > 0 && (
        <>
        <SeatFirstField planKey={key} value={entry.seatFirst} disabled={locked} />
        <Button
          // With parties that need a table and nothing done about it yet, this is the next step.
          variant={fresh && changed.length === 0 && waiting + needTable > 0 ? "default" : "secondary"}
          className="@max-3xl:col-span-full"
          pending={suggesting.suggesting}
          pendingLabel={t("seating.suggesting")}
          disabled={locked || rows.length === 0}
          onClick={() => void suggesting.suggest()}
        >
          <SparklesIcon aria-hidden="true" />
          {t("seating.suggest")}
        </Button>
        </>
      )}
    </div>
  );
}
