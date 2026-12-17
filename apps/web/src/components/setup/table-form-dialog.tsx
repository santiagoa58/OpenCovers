import { useT } from "@/i18n";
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
import type { Table } from "@/lib/api";
import { TableScopeField } from "@/components/table-scope-field";
import { submitLabel } from "./dialog-submit-label";
import { TableCountField, TableIdField, TableNameField, TableNamesHint, TableSeatsAndShape } from "./table-form-fields";
import { type OnlyOnDate, useTableForm } from "./use-table-form";

interface TableFormDialogProps {
  venueId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: Table | null;
  /** Offered for a new table: it may be in the room for that one day only. */
  onlyOn?: OnlyOnDate;
}

export function TableFormDialog({
  venueId,
  open,
  onOpenChange,
  initial,
  onlyOn,
}: TableFormDialogProps) {
  const t = useT();
  const { form, editing, existing, scope, setScope, submit } = useTableForm({ venueId, open, initial, onOpenChange, onlyOn });
  const { register, watch, formState: { errors, isSubmitting } } = form;
  const count = editing ? 1 : (watch("count") || 1);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? t("setup.table.editTitle") : t("setup.table.addTitle")}</DialogTitle>
          <DialogDescription>
            {editing ? t("setup.table.editDescription") : t("setup.table.addDescription")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          {editing ? (
            <TableNameField form={form} editing existing={existing} />
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-start gap-4">
              <TableNameField form={form} editing={false} existing={existing} />
              <TableCountField form={form} />
            </div>
          )}
          <TableNamesHint form={form} />
          <TableSeatsAndShape form={form} />

          <div className="space-y-2">
            <Label htmlFor="table-zone">{t("setup.table.zone")}</Label>
            <Input id="table-zone" placeholder={t("setup.table.zonePlaceholder")} {...register("zone")} />
          </div>

          {count <= 1 && <TableIdField form={form} editing={editing} />}

          {onlyOn && !editing && (
            <TableScopeField
              date={onlyOn.date}
              value={scope}
              onChange={setScope}
              keepLabel={t("seating.tables.keep")}
              keepHint={t("seating.tables.keepHint")}
            />
          )}

          {errors.root?.message && <InlineAlert reveal>{errors.root.message}</InlineAlert>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" pending={isSubmitting} pendingLabel={t("common.saving")}>
              {count > 1 ? t("setup.tables.addMany", { count }) : submitLabel(t, editing, "setup.tables.add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
