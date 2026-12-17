import { useState } from "react";
import type { useReservationActions } from "@/hooks/use-reservation-actions";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useT } from "@/i18n";
import { AssignTablesDialog } from "@/components/reservation/assign-tables-dialog";
import { CancelReservationDialog } from "@/components/reservation/cancel-reservation-dialog";
import { EditReservationDialog } from "@/components/reservation/edit-reservation-dialog";
import { ReservationPanel } from "@/components/reservation/reservation-panel";
import { ReservationTraceDialog } from "@/components/reservation/reservation-trace-dialog";
import type { RowTargets } from "./use-row-targets";

/** The dialogs and the panel a row opens. */
export function RowDialogs({
  venueId,
  readOnly,
  targets,
  actions,
}: {
  venueId: string;
  readOnly: boolean;
  targets: RowTargets;
  actions: ReturnType<typeof useReservationActions>;
}) {
  const t = useT();
  const { assigning, setAssigning, cancelling, setCancelling, editing, setEditing, tracing, setTracing, openId, setOpenId, deleting, setDeleting } =
    targets;
  // The count stays while the dialog closes, so it never reads "0 reservations" on its way out.
  const [count, setCount] = useState(0);
  if (deleting && deleting.length !== count) setCount(deleting.length);
  return (
    <>
      <ConfirmDialog
        open={deleting !== null}
        title={t("agenda.delete.title", { count })}
        description={t("agenda.delete.description", { count })}
        confirmLabel={t("agenda.delete.confirm", { count })}
        keepLabel={t("agenda.delete.keep", { count })}
        pending={actions.deleting}
        onConfirm={() => deleting && void actions.remove(deleting).finally(() => setDeleting(null))}
        onClose={() => setDeleting(null)}
      />
      <AssignTablesDialog
        venueId={venueId}
        reservation={assigning}
        onOpenChange={(open) => {
          if (!open) setAssigning(null);
        }}
      />
      <CancelReservationDialog
        reservation={cancelling}
        pending={actions.pending}
        onConfirm={() => cancelling && void actions.cancel(cancelling).finally(() => setCancelling(null))}
        onClose={() => setCancelling(null)}
      />
      <EditReservationDialog
        venueId={venueId}
        reservation={editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      />
      <ReservationPanel venueId={venueId} reservationId={openId} onClose={() => setOpenId(null)} readOnly={readOnly} />
      <ReservationTraceDialog
        venueId={venueId}
        reservation={tracing}
        onOpenChange={(open) => {
          if (!open) setTracing(null);
        }}
      />
    </>
  );
}
