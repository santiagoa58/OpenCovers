import { useEffect } from "react";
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

/** The form of the add and edit table dialog: what is typed, the tables that exist, and the submit. */
export function useTableForm({ venueId, open, initial, onOpenChange }: {
  venueId: string;
  open: boolean;
  initial?: Table | null;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const editing = Boolean(initial);
  const existing = useTables(open ? venueId : null).data?.tables ?? [];
  const form = useForm<TableFormValues>();
  const { reset, setError, setValue } = form;

  useEffect(() => {
    if (open) {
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

  async function onSubmit(values: TableFormValues) {
    const run = await saveRun(venueId, values, initial, existing);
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

  return { form, editing, existing, submit: form.handleSubmit(onSubmit) };
}
