import { useQueryClient } from "@tanstack/react-query";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useT } from "@/i18n";
import { useSeatingStore } from "@/stores/seating-store";
import { undoPlan } from "./use-plan";

/** Asked after Undo on an applied plan when taking it back writes to guests again. It outlives the worksheet, which has closed. */
export function UndoPlanDialog() {
  const t = useT();
  const queryClient = useQueryClient();
  const undoing = useSeatingStore((state) => state.undoing);
  const askUndo = useSeatingStore((state) => state.askUndo);
  return (
    <ConfirmDialog
      open={undoing !== null}
      title={t("seating.undoAsk.title")}
      description={t("seating.undoAsk.description", {
        count: undoing?.emails.length ?? 0,
        names: undoing?.emails.join(", ") ?? "",
      })}
      confirmLabel={t("seating.undoAsk.confirm")}
      keepLabel={t("seating.undoAsk.keep")}
      onConfirm={() => {
        if (undoing) void undoPlan(queryClient, undoing.venueId, undoing.body);
        askUndo(null);
      }}
      onClose={() => askUndo(null)}
    />
  );
}
