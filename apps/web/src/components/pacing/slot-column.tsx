import { UsersIcon } from "lucide-react";
import { cn } from "cn";
import { useT } from "@/i18n";
import type { PacingSlot } from "@/lib/api";
import { pacingLevel, pacingRatio } from "@/lib/pacing";
import { useTimeDisplay } from "@/lib/time-format";
import { LEVEL } from "./pacing-level-styles";

export function SlotColumn({
  slot,
  selected,
  onSelectTime,
}: {
  slot: PacingSlot;
  selected: boolean;
  onSelectTime: (time: string) => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const ratio = Math.min(pacingRatio(slot), 1);
  const style = LEVEL[pacingLevel(slot)];
  return (
    <button
      type="button"
      data-testid={`floor-slot-${slot.time}`}
      data-time={slot.time}
      aria-pressed={selected}
      aria-label={t("pacing.slotTitle", { time: displayTime(slot.time), covers: slot.covers, capacity: slot.capacity })}
      onClick={() => onSelectTime(slot.time)}
      className={cn(
        "flex w-14 shrink-0 snap-start flex-col items-center gap-0.5 rounded-lg px-1 py-1.5 press hover:bg-accent focus-visible:outline-2 focus-visible:outline-tint max-sm:w-[3.75rem]",
        selected && "bg-accent ring-2 ring-tint ring-inset",
      )}
      title={t("pacing.slotTitle", { time: displayTime(slot.time), covers: slot.covers, capacity: slot.capacity })}
    >
      <div className="flex h-10 w-full items-end overflow-hidden rounded-md bg-muted/70">
        {slot.covers > 0 && (
          // Full height, pushed down out of the well by what is free: a change of day slides it, with no layout to redo.
          <div
            className={cn("h-full w-full rounded-md transition-[translate] duration-gentle ease-move", style.bar)}
            style={{ translate: `0 ${100 - Math.max(ratio * 100, 6)}%` }}
          />
        )}
      </div>
      {/* TODO(phone): The time is 12px and the covers count under it 11px (text-[0.6875rem]), the figure that says how
          busy a slot is. Under the 12px floor on a phone. */}
      <div className={cn("whitespace-nowrap text-xs leading-4 font-semibold tabular-nums", selected ? "text-foreground" : "text-muted-foreground")}>
        {displayTime(slot.time)}
      </div>
      {/* Guests booked. The seats it is out of are the same for every slot, so they are said once, in the legend. */}
      <div className={cn("whitespace-nowrap text-[0.6875rem] leading-4 tabular-nums", slot.covers > 0 ? style.text : "text-muted-foreground/70")}>
        {slot.covers > 0 ? (
          <span aria-hidden="true" className="inline-flex items-center gap-0.5 font-semibold">
            <UsersIcon className="size-3" />
            {slot.covers}
          </span>
        ) : (
          <span aria-hidden="true">—</span>
        )}
      </div>
    </button>
  );
}
