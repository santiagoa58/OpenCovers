import { useEffect, useState } from "react";
import type { TableScope } from "@/components/table-scope-field";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { freeTableCell } from "@/components/floor/geometry";
import { useTables } from "@/hooks/use-tables";
import { useT, type Translate } from "@/i18n";
import { api, type Table } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { numberedNames } from "@/lib/table-names";
import { toast } from "@/lib/toast";
import { tableIdFrom } from "./table-id";

export interface TableFormValues {
  id: string;
  name: string;
  /** How many tables are added, numbered from the name. Always 1 when a table is edited. */
  count: number;
  seats: number;
  zone: string;
  shape: string;
}

/** Saves the table; a new one also gets a free place on the plan, so several added in a row are not one pile in the corner. */
async function saveTable(venueId: string, values: TableFormValues, initial: Table | null | undefined, existing: Table[]) {
  const editing = Boolean(initial);
  const id = initial ? initial.id : values.id;
  const saved = await api.upsertTable(venueId, {
    id,
    name: values.name,
    seats: values.seats,
    zone: values.zone || undefined,
    shape: values.shape,
  });
  if (editing) return;
  const others = (saved.tables ?? existing).filter((table) => table.id !== id && !table.layoutOnly);
  const cell = freeTableCell(others);
  // TODO(setup): A failed placement is swallowed. The table is saved and the form says "added", but it has no place on
  // the plan and may sit under another table. Report it, or tell the person to arrange the floor.
  await api.updateTableLayout(venueId, id, { x: cell.x, y: cell.y, rotation: 0 }).catch(() => undefined);
}

/**
 * Saves one table, or a run of tables numbered from the name, one after the other. Answers how many were saved before
 * one failed, the names of the run and the ids in use by then.
 */
async function saveRun(venueId: string, values: TableFormValues, initial: Table | null | undefined, existing: Table[]) {
  const names = initial ? [values.name] : numberedNames(values.name, values.count);
  const ids = existing.map((table) => table.id);
  for (const [done, name] of names.entries()) {
    const id = names.length > 1 ? tableIdFrom(name, ids) : values.id;
    try {
      await saveTable(venueId, { ...values, id, name }, initial, existing);
    } catch (error) {
      return { done, names, ids, error };
    }
    ids.push(id);
  }
  return { done: names.length, names, ids, error: undefined };
}

const savedMessage = (t: Translate, editing: boolean, count: number): string => {
  if (editing) return t("setup.table.updated");
  return count > 1 ? t("setup.table.addedMany", { count }) : t("setup.table.added");
};

/** Tables that are in the room for one day only: the form hands them over, with a free place each, and gets back what went wrong. */
export interface OnlyOnDate {
  date: string;
  add: (tables: Table[]) => Promise<string | null>;
}

/** The tables of a run as they are put out for a day: numbered from the name, each with an id and a free place. */
function tablesForDay(values: TableFormValues, existing: Table[]): Table[] {
  const taken = existing.map((table) => table.id);
  const placed = existing.filter((table) => !table.layoutOnly);
  return numberedNames(values.name, values.count).map((name) => {
    const id = tableIdFrom(name, taken);
    taken.push(id);
    const cell = freeTableCell(placed);
    const table = { id, name, seats: values.seats, zone: values.zone, shape: values.shape, posX: cell.x, posY: cell.y, rotation: 0 };
    placed.push(table);
    return table;
  });
}

/** The form of the add and edit table dialog: what is typed, the tables that exist, and the submit. */
export function useTableForm({ venueId, open, initial, onOpenChange, onlyOn }: {
  venueId: string;
  open: boolean;
  initial?: Table | null;
  onOpenChange: (open: boolean) => void;
  onlyOn?: OnlyOnDate;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const editing = Boolean(initial);
  const existing = useTables(open ? venueId : null).data?.tables ?? [];
  const form = useForm<TableFormValues>();
  const { reset, setError, setValue } = form;
  // For someone planning one day, a table that is only there that day is the least surprising: the room is as it was
  // the next day. A table kept in the room also changes what online booking offers on every other day.
  const [scope, setScope] = useState<TableScope>("date");

  useEffect(() => {
    if (open) {
      setScope("date");
      reset({
        id: initial?.id ?? "",
        name: initial?.name ?? "",
        count: 1,
        seats: initial?.seats ?? 2,
        zone: initial?.zone ?? "",
        shape: initial?.shape ?? "round",
      });
    }
  }, [open, initial, reset]);

  async function addForDay(values: TableFormValues, day: OnlyOnDate) {
    const failure = await day.add(tablesForDay(values, existing));
    if (failure === null) onOpenChange(false);
    else setError("root", { message: failure }); // i18n-ok
  }

  async function onSubmit(values: TableFormValues) {
    if (onlyOn && !editing && scope === "date") return addForDay(values, onlyOn);
    const run = await saveRun(venueId, values, initial, existing);
    // TODO(setup): Only tables and availability are read again. A new or resized table leaves the Floor plan, the
    // table choices, pacing capacity and layouts stale for up to 30 seconds. Invalidate floor, table-availability, pacing, layouts.
    await queryClient.invalidateQueries({ queryKey: ["tables", venueId] });
    await queryClient.invalidateQueries({ queryKey: ["availability", venueId] });
    if (run.error === undefined) {
      toast.success(savedMessage(t, editing, run.names.length));
      onOpenChange(false);
      return;
    }
    const reason = errorMessage(run.error, t("setup.table.saveFailed"));
    if (run.done > 0) {
      // The tables that were saved stay; the form keeps the rest, so trying again does not add any twice.
      const next = run.names[run.done] ?? values.name;
      setValue("name", next);
      setValue("count", run.names.length - run.done);
      setValue("id", tableIdFrom(next, run.ids));
    }
    // The dialog stays open, so the reason stays in it, next to the button, until the next try.
    setError("root", { message: run.done > 0 ? `${reason} ${t("setup.table.someAdded", { count: run.done })}` : reason }); // i18n-ok
  }

  return { form, editing, existing, scope, setScope, submit: form.handleSubmit(onSubmit) };
}
