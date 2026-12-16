import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/i18n";
import { ApiError } from "@/lib/api";
import { longDate } from "@/lib/date";
import { apiErrorText } from "@/lib/error-message";

/** Reservations still hold the table: how many, and the date of the first. Both missing when the answer did not say. */
export interface TableInUse {
  reservations?: number;
  nextDate?: string;
}

/** The refusal of a table removal, or null for any other failure. */
export function tableInUse(err: unknown): TableInUse | null {
  if (!(err instanceof ApiError) || err.code !== "table_in_use") return null;
  const { reservations, nextDate } = err.details ?? {};
  const counted = typeof reservations === "number" && Number.isInteger(reservations) && reservations > 0;
  const dated = typeof nextDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(nextDate);
  return counted && dated ? { reservations, nextDate } : {};
}

/**
 * Asks before a table is removed. When the removal is refused because reservations still hold the table, the answer
 * stays here, where the person asked: a notice would be gone before they had read which reservations to move.
 */
export function RemoveTableDialog({
  name,
  open,
  inUse,
  pending,
  onConfirm,
  onClose,
}: {
  name: string | undefined;
  open: boolean;
  inUse: TableInUse | null;
  pending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const refusal =
    inUse === null
      ? null
      : inUse.reservations !== undefined && inUse.nextDate !== undefined
        ? t("setup.tables.inUse", { count: inUse.reservations, date: longDate(inUse.nextDate) })
        : apiErrorText("table_in_use");
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{name ? t("setup.tables.confirmTitle", { name }) : t("setup.tables.confirmTitleFallback")}</DialogTitle>
          {refusal === null && <DialogDescription>{t("setup.tables.confirmDescription")}</DialogDescription>}
        </DialogHeader>
        {refusal !== null && (
          <DialogDescription asChild>
            <div>
              <InlineAlert>{refusal}</InlineAlert>
            </div>
          </DialogDescription>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            {t("setup.tables.keepLabel")}
          </Button>
          {/* Asking again gets the same answer until the reservations have moved, so there is nothing to confirm. */}
          {refusal === null && (
            <Button type="button" variant="destructive" onClick={onConfirm} disabled={pending}>
              {t("setup.tables.confirmLabel")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
