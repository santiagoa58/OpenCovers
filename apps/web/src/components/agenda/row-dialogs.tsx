import type { useReservationActions } from "@/hooks/use-reservation-actions";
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
  const { assigning, setAssigning, cancelling, setCancelling, editing, setEditing, tracing, setTracing, openId, setOpenId } = targets;
  return (
    <>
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
