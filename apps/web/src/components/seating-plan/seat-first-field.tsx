import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useT } from "@/i18n";
import type { SeatFirst } from "@/lib/api";
import { useSeatingStore } from "@/stores/seating-store";

const SEAT_FIRST: SeatFirst[] = ["biggest_groups", "most_guests", "most_parties"];

/** Who gets a table when not everyone fits: a question of tonight, so it is asked with the plan and not in Settings. */
export function SeatFirstField({ planKey, value, disabled }: { planKey: string; value: SeatFirst; disabled: boolean }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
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
