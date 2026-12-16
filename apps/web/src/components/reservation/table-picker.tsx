import { cn } from "cn";
import { BanIcon, CheckIcon, CircleAlertIcon, ClockIcon, SparklesIcon } from "lucide-react";
import { Seats } from "@/components/form-parts";
import { type Translate, useT } from "@/i18n";
import type { Table, TableAvailability } from "@/lib/api";
import { unavailableText } from "@/lib/error-message";
import { bestFit, idsOf, isWhole, seatsOf, type TableChoice, tableChoices, tapTable, trimTables, unavailableChosen } from "@/lib/table-choices";
import { useTimeDisplay } from "@/lib/time-format";

/** The one-tap answer beside the line above the grid: take the best fit, or keep only the tables the party needs. */
const CHIP =
  "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-tint/30 bg-accent px-3.5 text-sm font-medium text-accent-foreground transition-colors outline-none hover:border-tint focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.98] sm:min-h-9";

/** What a table that the floor layout does not offer says on its card. */
function closedStatus({ reason, until }: NonNullable<TableChoice["unavailable"]>, t: Translate, displayTime: (time: string) => string): string {
  if (reason === "joined") return t("reservation.picker.joinedLater");
  return until ? t("reservation.picker.closedUntil", { time: displayTime(until) }) : t("reservation.picker.closed");
}

/**
 * The venue's tables as an even grid of choices, grouped by zone. Every choice says the same three things in the
 * same places: the table's name, how many it seats, and whether it is free or until when it is taken. A line above
 * the grid speaks only when it adds something: what is still to do, that the chosen tables are too small, what
 * joined tables seat together, or that the party holds more tables than it needs (with one tap to keep only the
 * ones it does). One table that fits says nothing more: its own card already shows it as chosen.
 *
 * A party takes one table unless it does not fit: a tap on another table switches to it, and tables are joined
 * only while the chosen ones are too small (`tapTable`). The engine still accepts any list of tables from other
 * clients, so a reservation made elsewhere can arrive here holding more than it needs.
 *
 * A table another party holds during this reservation's table time says so. By default it stays choosable (the
 * engine decides, and its refusal is shown as a message); with `lockTaken` it cannot be chosen.
 *
 * The floor layout on at that time comes with `availability`: tables it joins are one choice, and a table it closes
 * says so and can only be dropped. When the party has such a table, the line above the grid says why it cannot stay.
 */
export function TablePicker({
  tables,
  selected,
  onChange,
  partySize,
  availability,
  ownTables = [],
  keeps = [],
  labelledBy,
  disabled = false,
  lockTaken = false,
  checking = false,
}: {
  tables: Table[];
  selected: string[];
  onChange: (next: string[]) => void;
  partySize: number;
  availability?: TableAvailability[];
  /** Tables this reservation already holds: they are not "taken" by someone else. */
  ownTables?: string[];
  /** The tables of a party that already sits: it stays there whatever the floor layout. */
  keeps?: string[];
  labelledBy?: string;
  disabled?: boolean;
  /** A taken table cannot be chosen (a new booking). One already chosen can still be dropped. */
  lockTaken?: boolean;
  /** Who holds each table is still being asked: nothing can be chosen yet. */
  checking?: boolean;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const choices = tableChoices(tables, availability, selected, keeps);
  // Nor is a join that this party holds a part of, unless somebody else holds another part: only a table that is held
  // itself says until when.
  const own = ({ id, reservedUntil }: TableAvailability) =>
    ownTables.includes(id) || (!reservedUntil && choices.some((choice) => idsOf(choice).includes(id) && idsOf(choice).some((member) => ownTables.includes(member))));
  const taken = new Map(
    (availability ?? [])
      .filter((entry) => !entry.available && !entry.unavailable && !own(entry))
      .map((entry) => [entry.id, entry]),
  );
  const zones = [...new Set(choices.map((choice) => choice.zone || ""))];
  const totalSeats = seatsOf(choices, selected);
  const blocked = unavailableChosen(choices, selected, keeps);
  const usable = selected.filter((id) => !blocked.some((table) => table.id === id));
  const tooSmall = selected.length > 0 && partySize > totalSeats;
  const guests = t("common.guests", { count: partySize });
  const nameOf = (ids: string[]) => ids.map((id) => tables.find((table) => table.id === id)?.name ?? id).join(" + ");

  if (tables.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("reservation.noTables")}</p>;
  }

  // The suggestion is help for a choice that is still open: once the chosen tables seat the party it would only be noise.
  const suggestion = selected.length === 0 || tooSmall || blocked.length > 0 ? bestFit(choices, partySize, new Set(taken.keys())) : [];
  const showSuggestion = suggestion.length > 0 && !disabled && !checking;
  const seats = t("common.seats", { count: totalSeats });
  // More tables than the party needs: only a reservation made before this rule, or by another client, has them.
  const needed = trimTables(choices, selected, partySize);
  const surplus = blocked.length === 0 && !tooSmall && needed.length < selected.length;
  const short = tooSmall && blocked.length === 0;
  const amber = surplus || blocked.length > 0;
  let summary: string | null = null;
  if (blocked.length > 0) summary = unavailableText(blocked.map((table) => ({ ...table, until: table.until && displayTime(table.until) })));
  else if (selected.length === 0) summary = t("reservation.picker.pick", { guests });
  else if (tooSmall) summary = t("reservation.picker.short", { tables: nameOf(selected), seats, guests });
  else if (surplus) summary = t("reservation.picker.surplus", { guests });
  else if (choices.filter((choice) => isWhole(choice, selected)).length > 1) summary = t("reservation.picker.joined", { tables: nameOf(selected), seats });

  return (
    <div className="@container space-y-3">
      {(summary || showSuggestion) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {summary && (
            <p
              data-testid="table-picker-summary"
              role={short ? "alert" : amber ? "status" : undefined}
              className={cn(
                "flex min-w-0 items-start gap-1.5 text-sm",
                short ? "font-medium text-destructive" : amber ? "font-medium text-warning" : "text-muted-foreground",
              )}
            >
              {(short || amber) && <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
              <span className="min-w-0 break-words">{summary}</span>
            </p>
          )}
          {surplus && !disabled && (
            <button type="button" onClick={() => onChange(needed)} className={CHIP}>
              {t("reservation.picker.keepOnly", { tables: nameOf(needed) })}
            </button>
          )}
          {showSuggestion && (
            <button type="button" onClick={() => onChange(suggestion)} className={CHIP}>
              <SparklesIcon aria-hidden="true" className="size-3.5" />
              {t("reservation.picker.bestFit", { tables: nameOf(suggestion) })}
            </button>
          )}
        </div>
      )}

      <fieldset aria-labelledby={labelledBy} className="min-w-0 space-y-3">
        {zones.map((zone) => (
          <div key={zone || "none"} className="space-y-1.5">
            {zones.length > 1 && (
              <p className="text-xs font-semibold text-muted-foreground first-letter:uppercase">{zone || t("floor.move.noZone")}</p>
            )}
            {/* One column when there is room for only a few words a line (very large text); the status wraps instead of being cut. */}
            <div className="grid grid-cols-1 gap-2 @[13rem]:grid-cols-2 @md:grid-cols-3">
              {choices
                .filter((table) => (table.zone || "") === zone)
                .map((table) => {
                  const { unavailable } = table;
                  const on = isWhole(table, selected);
                  const holds = idsOf(table).flatMap((id) => taken.get(id) ?? []);
                  const hold = holds.find((entry) => entry.reservedUntil) ?? holds[0];
                  const off = Boolean(hold || unavailable);
                  // A chosen table that another party holds keeps saying so: that is why the booking will be refused.
                  const status = unavailable
                    ? closedStatus(unavailable, t, displayTime)
                    : hold
                      ? hold.reservedUntil
                        ? t("reservation.picker.takenUntil", { time: displayTime(hold.reservedUntil) })
                        : t("reservation.picker.takenNow")
                      : on
                        ? t("reservation.picker.selected")
                        : checking
                          ? t("reservation.picker.checking")
                          : t("reservation.picker.free");
                  return (
                    <button
                      key={table.id}
                      type="button"
                      disabled={disabled || checking || (!on && (Boolean(unavailable) || (lockTaken && Boolean(hold))))}
                      aria-pressed={on}
                      aria-label={`${table.name}, ${t("common.seats", { count: table.seats })}, ${status}`}
                      onClick={() => onChange(unavailable ? selected.filter((id) => id !== table.id) : tapTable(choices, usable, table.id, partySize))}
                      className={cn(
                        "flex min-h-[3.75rem] flex-col justify-between gap-1 rounded-xl border px-3 py-2 text-left transition-[color,background-color,border-color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed",
                        on
                          ? "border-primary bg-primary text-primary-foreground shadow-sm"
                          : off
                            ? "border-dashed bg-muted/50 text-muted-foreground enabled:hover:border-solid enabled:hover:bg-accent"
                            : "bg-card hover:border-tint/50 hover:bg-accent disabled:opacity-60",
                      )}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="min-w-0 text-sm font-semibold break-words">{table.name}</span>
                        <Seats count={table.seats} className={cn("text-sm", on ? "opacity-90" : off ? "" : "text-muted-foreground")} />
                      </span>
                      <span className="flex items-start gap-1.5 text-xs font-medium">
                        {on && !off ? (
                          <CheckIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                        ) : unavailable ? (
                          <BanIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                        ) : hold ? (
                          <ClockIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                        ) : (
                          <span aria-hidden="true" className={cn("mt-1 size-2 shrink-0 rounded-full", checking ? "bg-muted-foreground/40" : "bg-success")} />
                        )}
                        <span className={cn("min-w-0 break-words", !on && !off && !checking && "text-success")}>{status}</span>
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </fieldset>
    </div>
  );
}
