import { cn } from "cn";
import { CheckIcon, CircleAlertIcon, ClockIcon, SparklesIcon } from "lucide-react";
import { Seats } from "@/components/reservation/form-parts";
import { useT } from "@/i18n";
import type { Table, TableAvailability } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";

/** Seats of the chosen tables, and whether they hold the party. */
export function seatsOf(tables: Table[], selected: string[]): number {
  return tables.filter((table) => selected.includes(table.id)).reduce((sum, table) => sum + table.seats, 0);
}

/**
 * The chosen tables without the ones the party can do without. It looks from the last one chosen back to the first
 * and drops a table whenever the others still seat everyone, so the first choices are the ones that stay.
 */
export function trimTables(tables: Table[], selected: string[], partySize: number): string[] {
  if (!(partySize > 0)) return selected;
  let kept = selected;
  for (const id of [...selected].reverse()) {
    const rest = kept.filter((other) => other !== id);
    if (rest.length > 0 && seatsOf(tables, rest) >= partySize) kept = rest;
  }
  return kept;
}

/**
 * What a tap on a table does to the choice. Joining tables is only for a party that does not fit yet: while the
 * chosen tables are too small the tapped one is added, and once they seat everyone it takes the place of the last
 * one chosen, so a party of two cannot end up holding five tables. A table added to ones that were too small can
 * make an earlier one unnecessary (a table for six after a table for two): that one is let go, oldest first. A tap
 * on a chosen table drops it.
 */
export function tapTable(tables: Table[], selected: string[], id: string, partySize: number): string[] {
  if (selected.includes(id)) return selected.filter((other) => other !== id);
  if (selected.length > 0 && seatsOf(tables, selected) >= partySize) return [...selected.slice(0, -1), id];
  let next = [...selected, id];
  if (!(partySize > 0)) return next;
  for (const earlier of selected) {
    const rest = next.filter((other) => other !== earlier);
    if (seatsOf(tables, rest) >= partySize) next = rest;
  }
  return next;
}

/**
 * The tables a host would pick for this party: the smallest free table that seats everyone or, when no single
 * table does, the fewest free tables of one zone that do (the largest first). Empty when the free tables cannot
 * seat the party.
 */
export function bestFit(tables: Table[], partySize: number, taken: ReadonlySet<string> = new Set()): string[] {
  if (!(partySize > 0)) return [];
  const free = tables.filter((table) => !taken.has(table.id));
  const single = free.filter((table) => table.seats >= partySize).sort((a, b) => a.seats - b.seats || a.name.localeCompare(b.name))[0];
  if (single) return [single.id];
  const combine = (pool: Table[]): Table[] | null => {
    const picked: Table[] = [];
    let seats = 0;
    for (const table of [...pool].sort((a, b) => b.seats - a.seats || a.name.localeCompare(b.name))) {
      if (seats >= partySize) break;
      picked.push(table);
      seats += table.seats;
    }
    return seats >= partySize ? picked : null;
  };
  const zones = [...new Set(free.map((table) => table.zone || ""))];
  const options = zones.map((zone) => combine(free.filter((table) => (table.zone || "") === zone))).filter((option): option is Table[] => option !== null);
  const spare = (option: Table[]) => option.reduce((sum, table) => sum + table.seats, 0) - partySize;
  options.sort((a, b) => a.length - b.length || spare(a) - spare(b));
  return (options[0] ?? combine(free) ?? []).map((table) => table.id);
}

/** The one-tap answer beside the line above the grid: take the best fit, or keep only the tables the party needs. */
const CHIP =
  "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-tint/30 bg-accent px-3.5 text-sm font-medium text-accent-foreground transition-colors outline-none hover:border-tint focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.98] sm:min-h-9";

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
  labelledBy?: string;
  disabled?: boolean;
  /** A taken table cannot be chosen (a new booking). One already chosen can still be dropped. */
  lockTaken?: boolean;
  /** Who holds each table is still being asked: nothing can be chosen yet. */
  checking?: boolean;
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
  const guests = t("common.guests", { count: partySize });
  const nameOf = (ids: string[]) => ids.map((id) => tables.find((table) => table.id === id)?.name ?? id).join(" + ");

  if (tables.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("reservation.noTables")}</p>;
  }

  // The suggestion is help for a choice that is still open: once the chosen tables seat the party it would only be noise.
  const suggestion = selected.length === 0 || tooSmall ? bestFit(tables, partySize, new Set(taken.keys())) : [];
  const showSuggestion = suggestion.length > 0 && !disabled && !checking;
  const seats = t("common.seats", { count: totalSeats });
  // More tables than the party needs: only a reservation made before this rule, or by another client, has them.
  const needed = trimTables(tables, selected, partySize);
  const surplus = !tooSmall && needed.length < selected.length;
  let summary: string | null = null;
  if (selected.length === 0) summary = t("reservation.picker.pick", { guests });
  else if (tooSmall) summary = t("reservation.picker.short", { tables: nameOf(selected), seats, guests });
  else if (surplus) summary = t("reservation.picker.surplus", { guests });
  else if (selected.length > 1) summary = t("reservation.picker.joined", { tables: nameOf(selected), seats });

  return (
    <div className="@container space-y-3">
      {(summary || showSuggestion) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {summary && (
            <p
              data-testid="table-picker-summary"
              role={tooSmall ? "alert" : surplus ? "status" : undefined}
              className={cn(
                "flex min-w-0 items-start gap-1.5 text-sm",
                tooSmall ? "font-medium text-destructive" : surplus ? "font-medium text-warning" : "text-muted-foreground",
              )}
            >
              {(tooSmall || surplus) && <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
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
              {tables
                .filter((table) => (table.zone || "") === zone)
                .map((table) => {
                  const on = selected.includes(table.id);
                  const hold = taken.get(table.id);
                  // A chosen table that another party holds keeps saying so: that is why the booking will be refused.
                  const status = hold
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
                      disabled={disabled || checking || (lockTaken && Boolean(hold) && !on)}
                      aria-pressed={on}
                      aria-label={`${table.name}, ${t("common.seats", { count: table.seats })}, ${status}`}
                      onClick={() => onChange(tapTable(tables, selected, table.id, partySize))}
                      className={cn(
                        "flex min-h-[3.75rem] flex-col justify-between gap-1 rounded-xl border px-3 py-2 text-left transition-[color,background-color,border-color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed",
                        on
                          ? "border-primary bg-primary text-primary-foreground shadow-sm"
                          : hold
                            ? "border-dashed bg-muted/50 text-muted-foreground enabled:hover:border-solid enabled:hover:bg-accent"
                            : "bg-card hover:border-tint/50 hover:bg-accent disabled:opacity-60",
                      )}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="min-w-0 text-sm font-semibold break-words">{table.name}</span>
                        <Seats count={table.seats} className={cn("text-sm", on ? "opacity-90" : hold ? "" : "text-muted-foreground")} />
                      </span>
                      <span className="flex items-start gap-1.5 text-xs font-medium">
                        {on && !hold ? (
                          <CheckIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                        ) : hold ? (
                          <ClockIcon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                        ) : (
                          <span aria-hidden="true" className={cn("mt-1 size-2 shrink-0 rounded-full", checking ? "bg-muted-foreground/40" : "bg-success")} />
                        )}
                        <span className={cn("min-w-0 break-words", !on && !hold && !checking && "text-success")}>{status}</span>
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
