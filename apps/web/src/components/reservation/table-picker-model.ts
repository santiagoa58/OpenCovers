import type { Translate } from "@/i18n";
import type { Table, TableAvailability } from "@/lib/api";
import { unavailableText } from "@/lib/error-message";
import {
  bestFit,
  idsOf,
  isWhole,
  seatsOf,
  trimTables,
  unavailableChosen,
  type TableChoice,
} from "@/lib/table-choices";

/** The tables another party holds during this reservation's table time, by id. */
export function takenTables(
  choices: TableChoice[],
  availability: TableAvailability[] | undefined,
  ownTables: string[],
): Map<string, TableAvailability> {
  // Nor is a join that this party holds a part of, unless somebody else holds another part: only a table that is held
  // itself says until when.
  const own = ({ id, reservedUntil }: TableAvailability) =>
    ownTables.includes(id) ||
    (!reservedUntil && choices.some((choice) => idsOf(choice).includes(id) && idsOf(choice).some((member) => ownTables.includes(member))));
  return new Map(
    (availability ?? [])
      .filter((entry) => !entry.available && !entry.unavailable && !own(entry))
      .map((entry) => [entry.id, entry]),
  );
}

/** How the line above the grid reads: red when the chosen tables are too small, amber when something must change. */
export type NoticeKind = "short" | "amber" | "plain";

export interface PickerState {
  choices: TableChoice[];
  zones: string[];
  /** The chosen tables the floor layout in force still offers. */
  usable: string[];
  summary: string | null;
  kind: NoticeKind;
  /** More tables than the party needs, and the ones it does. */
  surplus: boolean;
  needed: string[];
  suggestion: string[];
  nameOf: (ids: string[]) => string;
}

type PickerInput = {
  tables: Table[];
  choices: TableChoice[];
  selected: string[];
  partySize: number;
  keeps: string[];
  taken: Map<string, TableAvailability>;
  disabled: boolean;
  checking: boolean;
};

type Facts = { choices: TableChoice[]; selected: string[]; guests: string; seats: string; blocked: ReturnType<typeof unavailableChosen> };

/** What the line above the grid says, or null when it has nothing to add. */
function summaryText(facts: Facts, tooSmall: boolean, surplus: boolean, nameOf: (ids: string[]) => string, t: Translate, displayTime: (time: string) => string): string | null {
  const { choices, selected, guests, seats, blocked } = facts;
  if (blocked.length > 0) return unavailableText(blocked.map((table) => ({ ...table, until: table.until && displayTime(table.until) })));
  if (selected.length === 0) return t("reservation.picker.pick", { guests });
  if (tooSmall) return t("reservation.picker.short", { tables: nameOf(selected), seats, guests });
  if (surplus) return t("reservation.picker.surplus", { guests });
  if (choices.filter((choice) => isWhole(choice, selected)).length > 1) return t("reservation.picker.joined", { tables: nameOf(selected), seats });
  return null;
}

function noticeKind(tooSmall: boolean, blocked: number, surplus: boolean): NoticeKind {
  if (tooSmall && blocked === 0) return "short";
  return surplus || blocked > 0 ? "amber" : "plain";
}

/** Everything the picker decides before it draws: the choices, what is wrong with them, and what to say about it. */
export function pickerState(input: PickerInput, t: Translate, displayTime: (time: string) => string): PickerState {
  const { tables, choices, selected, partySize, keeps, taken, disabled, checking } = input;
  const blocked = unavailableChosen(choices, selected, keeps);
  const tooSmall = selected.length > 0 && partySize > seatsOf(choices, selected);
  const guests = t("common.guests", { count: partySize });
  const nameOf = (ids: string[]) => ids.map((id) => tables.find((table) => table.id === id)?.name ?? id).join(" + ");

  // The suggestion is help for a choice that is still open: once the chosen tables seat the party it would only be noise.
  const open = selected.length === 0 || tooSmall || blocked.length > 0;
  const suggestion = open && !disabled && !checking ? bestFit(choices, partySize, new Set(taken.keys())) : [];
  // More tables than the party needs: said, with one tap to keep only those, and never taken away for the person.
  const needed = trimTables(choices, selected, partySize);
  const surplus = blocked.length === 0 && !tooSmall && needed.length < selected.length;
  const seats = t("common.seats", { count: seatsOf(choices, selected) });
  const facts = { choices, selected, guests, seats, blocked };

  return {
    choices,
    zones: [...new Set(choices.map((choice) => choice.zone || ""))],
    usable: selected.filter((id) => !blocked.some((table) => table.id === id)),
    summary: summaryText(facts, tooSmall, surplus, nameOf, t, displayTime),
    kind: noticeKind(tooSmall, blocked.length, surplus),
    surplus,
    needed,
    suggestion,
    nameOf,
  };
}
