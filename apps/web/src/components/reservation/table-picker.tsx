import { useState } from "react";
import { cn } from "cn";
import { CircleAlertIcon, LayoutGridIcon, ListIcon, SparklesIcon } from "lucide-react";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useT } from "@/i18n";
import type { Table, TableAvailability } from "@/lib/api";
import { hasPlaces } from "@/lib/room-places";
import { idsOf, isWhole, tableChoices, tapTable, type TableChoice } from "@/lib/table-choices";
import { useTimeDisplay } from "@/lib/time-format";
import { TableCard } from "./table-card";
import { TableRoom } from "./table-room";
import { type NoticeKind, type PickerState, pickerState, takenTables } from "./table-picker-model";

/** The one-tap answer beside the line above the grid: take the best fit, or keep only the tables the party needs. */
const CHIP =
  "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-tint/30 bg-accent px-3.5 text-sm font-medium text-accent-foreground press outline-none hover:border-tint focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:min-h-9";

/**
 * The venue's tables to choose from: on the floor plan where they stand, when the room is drawn, or as an even grid of
 * choices grouped by zone. Every choice says the same three things in the
 * same places: the table's name, how many it seats, and whether it is free or until when it is taken. A line above
 * the grid speaks only when it adds something: what is still to do, that the chosen tables are too small, what
 * joined tables seat together, or that the party holds more tables than it needs (with one tap to keep only the
 * ones it does). One table that fits says nothing more: its own card already shows it as chosen.
 *
 * A tap on a table that seats the party by itself switches to it; a smaller one is added, as many as are tapped
 * (`tapTable`). More tables than the party needs are said, with one tap to keep only the ones it does.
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
  const [view, setView] = useState<"room" | "list">("room");
  const choices = tableChoices(tables, availability, selected, keeps);
  const taken = takenTables(choices, availability, ownTables);
  const state = pickerState({ tables, choices, selected, partySize, keeps, taken, disabled, checking }, t, displayTime);

  if (tables.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("reservation.noTables")}</p>;
  }

  const pick = (table: TableChoice) => onChange(table.unavailable ? selected.filter((id) => id !== table.id) : tapTable(state.choices, state.usable, table.id, partySize));
  const lockedOf = (table: TableChoice) => disabled || checking || (!isWhole(table, selected) && (Boolean(table.unavailable) || (lockTaken && idsOf(table).some((id) => taken.has(id)))));
  // The room is the way to choose when every table has a place in it: where a table stands says more than its name.
  const drawn = hasPlaces(tables);
  const shown = drawn ? view : "list";

  return (
    <div className="@container space-y-3">
      {drawn && (
        <SegmentedControl
          size="sm"
          label={t("reservation.picker.viewLabel")}
          value={shown}
          onChange={setView}
          options={[
            { value: "room", label: t("reservation.picker.room"), icon: LayoutGridIcon },
            { value: "list", label: t("reservation.picker.list"), icon: ListIcon },
          ]}
        />
      )}
      <PickerNotice state={state} disabled={disabled} onChange={onChange} />
      {shown === "room" ? (
        <TableRoom {...{ tables, selected, taken, lockedOf, labelledBy }} choices={state.choices} onPick={pick} />
      ) : (
        <TableList {...{ state, selected, taken, checking, lockedOf, labelledBy }} onPick={pick} />
      )}
    </div>
  );
}

/** The tables as an even grid of cards, grouped by zone and in the order a person counts them. */
function TableList({ state, selected, taken, checking, lockedOf, labelledBy, onPick }: {
  state: PickerState;
  selected: string[];
  taken: Map<string, TableAvailability>;
  checking: boolean;
  lockedOf: (table: TableChoice) => boolean;
  labelledBy?: string;
  onPick: (table: TableChoice) => void;
}) {
  const t = useT();
  return (
    <fieldset aria-labelledby={labelledBy} className="min-w-0 space-y-3">
      {state.zones.map((zone) => (
        <div key={zone || "none"} className="space-y-1.5">
          {state.zones.length > 1 && <p className="text-xs font-semibold text-muted-foreground first-letter:uppercase">{zone || t("floor.move.noZone")}</p>}
          {/* One column when there is room for only a few words a line (very large text); the status wraps instead of being cut. */}
          <div className="grid grid-cols-1 gap-2 @[13rem]:grid-cols-2 @md:grid-cols-3">
            {state.choices
              .filter((table) => (table.zone || "") === zone)
              .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
              .map((table) => {
                const holds = idsOf(table).flatMap((id) => taken.get(id) ?? []);
                return (
                  <TableCard
                    key={table.id}
                    table={table}
                    on={isWhole(table, selected)}
                    hold={holds.find((entry) => entry.reservedUntil) ?? holds[0]}
                    checking={checking}
                    disabled={lockedOf(table)}
                    onTap={() => onPick(table)}
                  />
                );
              })}
          </div>
        </div>
      ))}
    </fieldset>
  );
}

const NOTICE: Record<NoticeKind, { role?: "alert" | "status"; className: string }> = {
  short: { role: "alert", className: "font-medium text-destructive" },
  amber: { role: "status", className: "font-medium text-warning" },
  plain: { className: "text-muted-foreground" },
};

/** The line above the grid, with the one-tap answers that go with it. */
function PickerNotice({ state, disabled, onChange }: { state: PickerState; disabled: boolean; onChange: (next: string[]) => void }) {
  const t = useT();
  const { summary, suggestion, kind } = state;
  if (!summary && suggestion.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      {summary && (
        <p
          data-testid="table-picker-summary"
          role={NOTICE[kind].role}
          className={cn("flex min-w-0 items-start gap-1.5 text-sm", NOTICE[kind].className)}
        >
          {kind !== "plain" && <CircleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
          <span className="min-w-0 break-words">{summary}</span>
        </p>
      )}
      {state.surplus && !disabled && (
        <button type="button" onClick={() => onChange(state.needed)} className={CHIP}>
          {t("reservation.picker.keepOnly", { tables: state.nameOf(state.needed) })}
        </button>
      )}
      {suggestion.length > 0 && (
        <button type="button" onClick={() => onChange(suggestion)} className={CHIP}>
          <SparklesIcon aria-hidden="true" className="size-3.5" />
          {t("reservation.picker.bestFit", { tables: state.nameOf(suggestion) })}
        </button>
      )}
    </div>
  );
}
