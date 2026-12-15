import { cn } from "cn";
import { CheckIcon } from "lucide-react";
import { useT } from "@/i18n";
import type { Table, TableAvailability } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";

/** Seats of the chosen tables, and whether they hold the party. */
export function seatsOf(tables: Table[], selected: string[]): number {
  return tables.filter((table) => selected.includes(table.id)).reduce((sum, table) => sum + table.seats, 0);
}

/**
 * The venue's tables as toggles, grouped by zone. A table another party holds during this reservation's table time
 * says so and until when, but stays selectable: the engine decides, and its refusal is shown as a message.
 */
export function TablePicker({
  tables,
  selected,
  onChange,
  partySize,
  availability,
  ownTables = [],
  labelledBy,
  disabled = false,
}: {
  tables: Table[];
  selected: string[];
  onChange: (next: string[]) => void;
  partySize: number;
  availability?: TableAvailability[];
  /** Tables this reservation already holds: they are not "taken" by someone else. */
  ownTables?: string[];
  labelledBy?: string;
  disabled?: boolean;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const taken = new Map(
    (availability ?? [])
      .filter((entry) => !entry.available && !ownTables.includes(entry.id))
      .map((entry) => [entry.id, entry]),
  );
  const zones = [...new Set(tables.map((table) => table.zone || ""))];
  const totalSeats = seatsOf(tables, selected);
  const tooSmall = selected.length > 0 && partySize > totalSeats;

  if (tables.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("reservation.noTables")}</p>;
  }

  return (
    <div className="space-y-3">
      <fieldset aria-labelledby={labelledBy} className="min-w-0 space-y-3">
        {zones.map((zone) => (
          <div key={zone || "none"} className="space-y-1.5">
            {zones.length > 1 && (
              <p className="text-xs font-medium text-muted-foreground">{zone || t("floor.move.noZone")}</p>
            )}
            <div className="flex flex-wrap gap-2">
              {tables
                .filter((table) => (table.zone || "") === zone)
                .map((table) => {
                  const on = selected.includes(table.id);
                  const hold = taken.get(table.id);
                  return (
                    <button
                      key={table.id}
                      type="button"
                      disabled={disabled}
                      aria-pressed={on}
                      title={hold?.reservedUntil ? t("reservation.tableAvailability.until", { time: displayTime(hold.reservedUntil) }) : undefined}
                      onClick={() => onChange(on ? selected.filter((id) => id !== table.id) : [...selected, table.id])}
                      className={cn(
                        "inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 sm:min-h-9",
                        on
                          ? "border-primary bg-primary text-primary-foreground"
                          : hold
                            ? "border-dashed text-muted-foreground hover:bg-accent"
                            : table.seats < partySize
                              ? "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                              : "bg-card hover:bg-accent hover:text-accent-foreground",
                      )}
                    >
                      {on && <CheckIcon className="size-3.5" aria-hidden="true" />}
                      <span>{table.name}</span>
                      <span className={cn("text-xs tabular-nums", on ? "opacity-80" : "text-muted-foreground")}>
                        {hold?.reservedUntil
                          ? t("reservation.picker.taken", { seats: table.seats, time: displayTime(hold.reservedUntil) })
                          : table.seats}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </fieldset>
      <p className={cn("text-sm", tooSmall ? "text-destructive" : "text-muted-foreground")}>
        {t("reservation.selected", {
          seats: t("common.seats", { count: totalSeats }),
          guests: t("common.guests", { count: partySize }),
        })}
      </p>
      {tooSmall && (
        <p role="alert" className="text-sm text-destructive">
          {t("reservation.partyTooLarge")}
        </p>
      )}
    </div>
  );
}
