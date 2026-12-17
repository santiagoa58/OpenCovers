import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { freeTableCell } from "@/components/floor/geometry";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import { api, type Table } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";

export interface TableFormValues {
  id: string;
  name: string;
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
  const { reset, setError } = form;

  useEffect(() => {
    if (open) {
      reset({
        id: initial?.id ?? "",
        name: initial?.name ?? "",
        seats: initial?.seats ?? 2,
        zone: initial?.zone ?? "",
        shape: initial?.shape ?? "round",
      });
    }
  }, [open, initial, reset]);

  async function onSubmit(values: TableFormValues) {
    try {
      await saveTable(venueId, values, initial, existing);
      await queryClient.invalidateQueries({ queryKey: ["tables", venueId] });
      await queryClient.invalidateQueries({ queryKey: ["availability", venueId] });
      toast.success(editing ? t("setup.table.updated") : t("setup.table.added"));
      onOpenChange(false);
    } catch (err) {
      // The dialog stays open, so the reason stays in it, next to the button, until the next try.
      setError("root", { message: errorMessage(err, t("setup.table.saveFailed")) }); // i18n-ok
    }
  }

  return { form, editing, existing, submit: form.handleSubmit(onSubmit) };
}
