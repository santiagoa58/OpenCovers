import { type FormEvent, useState } from "react";
import { focusFirstError } from "@/lib/focus-first-error";
import { tableIdFrom } from "@/components/setup/table-id";
import { useT, type Translate } from "@/i18n";
import type { Table } from "@/lib/api";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The first "Table 1", "Table 2"... that no other table has. */
function freeName(taken: (name: string) => boolean, t: Translate): string {
  let number = 1;
  while (taken(t("layouts.extra.defaultName", { number }))) number += 1;
  return t("layouts.extra.defaultName", { number });
}

/** What is wrong with the name, if anything. */
function nameProblemOf(name: string, taken: (name: string) => boolean, t: Translate): string | null {
  if (!name.trim()) return t("setup.form.nameRequired");
  return taken(name) ? t("layouts.extra.nameTaken") : null;
}

/** The fields of a table that is only in the room with a layout, and what is saved when they are right. */
export function useExtraTableForm(table: Table | undefined, others: Table[], onSave: (table: Table) => void) {
  const t = useT();
  const taken = (name: string) => others.some((other) => same(other.name, name));
  const [name, setName] = useState(() => table?.name ?? freeName(taken, t));
  const [seats, setSeats] = useState(String(table?.seats ?? 4));
  const [zone, setZone] = useState(table?.zone ?? "");
  const [shape, setShape] = useState(table?.shape ?? "square");
  const [tried, setTried] = useState(false);
  const nameProblem = nameProblemOf(name, taken, t);
  const count = Number(seats);
  const seatsProblem = Number.isInteger(count) && count >= 1 ? null : t("setup.table.seatsMin");

  function submit(event: FormEvent) {
    event.preventDefault();
    // The dialog is inside the editor's own, whose form must not be sent with it.
    event.stopPropagation();
    setTried(true);
    if (nameProblem || seatsProblem) {
      focusFirstError(event.currentTarget as HTMLElement);
      return;
    }
    onSave({
      ...(table ?? { id: tableIdFrom(name, others.map((other) => other.id)), posX: 0, posY: 0, rotation: 0 }),
      name: name.trim(),
      seats: count,
      zone: zone.trim(),
      shape,
    });
  }

  return { name, setName, seats, setSeats, zone, setZone, shape, setShape, tried, nameProblem, seatsProblem, submit };
}

export type ExtraTableForm = ReturnType<typeof useExtraTableForm>;
