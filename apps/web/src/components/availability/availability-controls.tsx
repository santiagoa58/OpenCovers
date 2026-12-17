import { useEffect, useState } from "react";
import { DayNav } from "@/components/day-nav";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { useT } from "@/i18n";

/** The day and the party size the free times are asked for. */
export function AvailabilityControls({
  date,
  onDateChange,
  partySize,
  onPartySizeChange,
}: {
  date: string;
  onDateChange: (date: string) => void;
  partySize: number;
  onPartySizeChange: (size: number) => void;
}) {
  const t = useT();
  // What the number field shows while it is being typed in; the address only ever holds a whole party.
  const [typed, setTyped] = useState(partySize);
  useEffect(() => setTyped(partySize), [partySize]);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-4 rounded-xl border bg-card p-4 lg:grid-cols-[auto_minmax(0,28rem)] lg:items-end lg:justify-between">
      <div className="min-w-0 space-y-1.5">
        <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t("availability.day")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <DayNav date={date} onChange={onDateChange} />
        </div>
      </div>
      <div className="space-y-1.5">
        <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t("availability.partySize")}</p>
        <PartySizeField
          label={t("availability.partySize")}
          value={typed}
          onChange={(next) => {
            setTyped(next);
            if (Number.isSafeInteger(next) && next >= 1) onPartySizeChange(next);
          }}
        />
      </div>
    </div>
  );
}
