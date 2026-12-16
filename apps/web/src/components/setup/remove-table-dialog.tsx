import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT, type Translate } from "@/i18n";
import type { TableInUse } from "./table-in-use";
import { longDate } from "@/lib/date";
import { apiErrorText } from "@/lib/error-message";

function refusalText(inUse: TableInUse, t: Translate): string | null {
  if (inUse.reservations === undefined || inUse.nextDate === undefined) return apiErrorText("table_in_use");
  return t("setup.tables.inUse", { count: inUse.reservations, date: longDate(inUse.nextDate) });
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
  const refusal = inUse === null ? null : refusalText(inUse, t);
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
