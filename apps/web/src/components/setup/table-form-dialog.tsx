import { errorMessage } from "@/lib/error-message";
import { useT } from "@/i18n";
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { toast } from "@/lib/toast";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { freeTableCell } from "@/components/floor/geometry";
import { useTables } from "@/hooks/use-tables";
import { api, type Table } from "@/lib/api";
import { FieldMessage } from "@/components/form-parts";

interface TableFormValues {
  id: string;
  name: string;
  seats: number;
  zone: string;
  shape: string;
}

/** A technical id made from the name a person typed ("Window 2" gives "window-2"), not yet used by another table. */
export function tableIdFrom(name: string, taken: string[]): string {
  const base =
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "table";
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n += 1) if (!taken.includes(`${base}-${n}`)) return `${base}-${n}`;
}

interface TableFormDialogProps {
  venueId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: Table | null;
}

export function TableFormDialog({
  venueId,
  open,
  onOpenChange,
  initial,
}: TableFormDialogProps) {
  const t = useT();
  const queryClient = useQueryClient();
  const editing = Boolean(initial);

  const existing = useTables(open ? venueId : null).data?.tables ?? [];

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    setError,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<TableFormValues>();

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
      const id = editing ? (initial as Table).id : values.id;
      const saved = await api.upsertTable(venueId, {
        id,
        name: values.name,
        seats: values.seats,
        zone: values.zone || undefined,
        shape: values.shape,
      });
      // A new table gets a free place on the plan, so several added in a row are not one pile in the corner.
      if (!editing) {
        const others = (saved.tables ?? existing).filter((table) => table.id !== id && !table.layoutOnly);
        const cell = freeTableCell(others);
        await api.updateTableLayout(venueId, id, { x: cell.x, y: cell.y, rotation: 0 }).catch(() => undefined);
      }
      await queryClient.invalidateQueries({ queryKey: ["tables", venueId] });
      await queryClient.invalidateQueries({ queryKey: ["availability", venueId] });
      toast.success(editing ? t("setup.table.updated") : t("setup.table.added"));
      onOpenChange(false);
    } catch (err) {
      // The dialog stays open, so the reason stays in it, next to the button, until the next try.
      setError("root", { message: errorMessage(err, t("setup.table.saveFailed")) }); // i18n-ok
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
      >
        <DialogHeader>
          <DialogTitle>{editing ? t("setup.table.editTitle") : t("setup.table.addTitle")}</DialogTitle>
          <DialogDescription>
            {editing ? t("setup.table.editDescription") : t("setup.table.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="table-name">{t("setup.form.name")}</Label>
            <Input
              id="table-name"
              placeholder={t("setup.table.namePlaceholder")}
              {...register("name", {
                required: t("setup.form.nameRequired"),
                // An extra table of a floor layout is not in this list, so staff could not tell the two apart later.
                validate: (name) =>
                  !existing.some((table) => table.layoutOnly && table.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase()) ||
                  t("layouts.extra.nameTaken"),
                // The id follows the name until a person writes their own.
                onChange: (event) => {
                  if (!editing && !dirtyFields.id) setValue("id", tableIdFrom(event.target.value, existing.map((table) => table.id)));
                },
              })}
            />
            {errors.name && (
              <FieldMessage>{errors.name.message}</FieldMessage>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="table-seats">{t("setup.table.seats")}</Label>
              <Input
                id="table-seats"
                type="number"
                min={1}
                {...register("seats", {
                  required: t("setup.table.seatsRequired"),
                  valueAsNumber: true,
                  min: { value: 1, message: t("setup.table.seatsMin") },
                })}
              />
              {errors.seats && (
                <FieldMessage>{errors.seats.message}</FieldMessage>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="table-shape">{t("setup.table.shape")}</Label>
              <NativeSelect id="table-shape" {...register("shape")}>
                <option value="round">{t("setup.table.shape.round")}</option>
                <option value="oval">{t("setup.table.shape.oval")}</option>
                <option value="square">{t("setup.table.shape.square")}</option>
                <option value="rectangle">{t("setup.table.shape.rectangle")}</option>
                <option value="long">{t("setup.table.shape.long")}</option>
              </NativeSelect>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="table-zone">{t("setup.table.zone")}</Label>
            <Input id="table-zone" placeholder={t("setup.table.zonePlaceholder")} {...register("zone")} />
          </div>

          <div className="space-y-2">
            <Label htmlFor="table-id">{t("setup.table.id")}</Label>
            <Input
              id="table-id"
              placeholder="t1" // i18n-ok
              disabled={editing}
              aria-describedby="table-id-help"
              className="font-mono"
              {...register("id", { required: t("setup.table.idRequired") })}
            />
            <p id="table-id-help" className="text-sm text-muted-foreground">
              {editing ? t("setup.table.idFixed") : t("setup.table.idHelp")}
            </p>
            {errors.id && (
              <FieldMessage>{errors.id.message}</FieldMessage>
            )}
          </div>

          {errors.root?.message && <InlineAlert reveal>{errors.root.message}</InlineAlert>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? t("common.saving") : editing ? t("setup.form.saveChanges") : t("setup.tables.add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
