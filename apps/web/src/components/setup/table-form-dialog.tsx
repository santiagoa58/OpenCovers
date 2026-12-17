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
import { submitLabel } from "./dialog-submit-label";
import { TableIdField, TableNameField, TableSeatsAndShape } from "./table-form-fields";
import { useTableForm } from "./use-table-form";

// Kept for importers outside this folder; new code imports it from ./table-id.
export { tableIdFrom } from "./table-id";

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
  const { form, editing, existing, submit } = useTableForm({ venueId, open, initial, onOpenChange });
  const { register, formState: { errors, isSubmitting } } = form;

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
          <TableNameField form={form} editing={editing} existing={existing} />
          <TableSeatsAndShape form={form} />

          <div className="space-y-2">
            <Label htmlFor="table-zone">{t("setup.table.zone")}</Label>
            <Input id="table-zone" placeholder={t("setup.table.zonePlaceholder")} {...register("zone")} />
          </div>

          <TableIdField form={form} editing={editing} />

          {errors.root?.message && <InlineAlert reveal>{errors.root.message}</InlineAlert>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {submitLabel(t, { isSubmitting, editing }, "setup.tables.add")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
