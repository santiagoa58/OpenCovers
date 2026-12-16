import { useState } from "react";
import { ClockIcon, HistoryIcon, MapPinIcon, PencilIcon, UsersIcon } from "lucide-react";
import { StatusBadge } from "@/components/agenda/status-badge";
import { ReconfirmationPill } from "@/components/preshift/reconfirmation-pill";
import { CancelReservationDialog } from "@/components/reservation/cancel-reservation-dialog";
import { EditReservationDialog } from "@/components/reservation/edit-reservation-dialog";
import { ReservationAnnotations } from "@/components/reservation/reservation-annotations";
import { ReservationTraceDialog } from "@/components/reservation/reservation-trace-dialog";
import { FormSection } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { SheetBody, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useT } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { longDate } from "@/lib/date";
import { useTimeDisplay } from "@/lib/time-format";
import { PanelStatusActions } from "./panel-actions";
import { PanelTables } from "./panel-tables";
import { useChosenTables, usePanelActions } from "./use-panel-tables";

/** One reservation: its state and actions, its tables, its details, and the dialogs they open. */
export function PanelContent({
  venueId,
  reservation: r,
  onClose,
  onMoveOnFloor,
  readOnly,
  className,
}: {
  venueId: string;
  reservation: Reservation;
  onClose: () => void;
  onMoveOnFloor?: (reservation: Reservation) => void;
  readOnly: boolean;
  /** On the header and the body: how they arrive when they take the place of the placeholder. */
  className?: string;
}) {
  const chosen = useChosenTables(venueId, r, readOnly);
  const panel = usePanelActions(venueId, r, chosen, onClose);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [editing, setEditing] = useState(false);
  const [tracing, setTracing] = useState(false);

  return (
    <>
      <PanelHeader reservation={r} names={chosen.names} className={className} />
      <SheetBody className={className}>
        {!readOnly && r.status !== "cancelled" && (
          <PanelStatusActions reservation={r} chosen={chosen} panel={panel} onCancel={() => setConfirmCancel(true)} />
        )}
        <PanelTables reservation={r} chosen={chosen} panel={panel} readOnly={readOnly} onMoveOnFloor={onMoveOnFloor} />
        <PanelDetails reservation={r} readOnly={readOnly} onEdit={() => setEditing(true)} onTrace={() => setTracing(true)} />
      </SheetBody>

      <CancelReservationDialog
        reservation={confirmCancel ? r : null}
        pending={panel.pending}
        onConfirm={() =>
          void panel.cancel().then((ok) => {
            setConfirmCancel(false);
            if (ok) onClose();
          })
        }
        onClose={() => setConfirmCancel(false)}
      />
      <EditReservationDialog venueId={venueId} reservation={editing ? r : null} onOpenChange={(open) => !open && setEditing(false)} />
      <ReservationTraceDialog venueId={venueId} reservation={tracing ? r : null} onOpenChange={(open) => !open && setTracing(false)} />
    </>
  );
}

function PanelHeader({ reservation: r, names, className }: { reservation: Reservation; names: (ids: string[]) => string; className?: string }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  return (
    <SheetHeader className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <SheetTitle className="min-w-0 break-words">{r.guest.name || t("agenda.rowGuestless")}</SheetTitle>
        <StatusBadge status={r.status} />
      </div>
      <SheetDescription asChild>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <ClockIcon className="size-4 shrink-0" aria-hidden="true" />
            {/* One run of text, so a long date wraps like a sentence when the text is large. */}
            <span className="min-w-0">
              <span className="inline-block first-letter:uppercase">{longDate(r.date)}</span> · {displayTime(r.time)}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <UsersIcon className="size-4" aria-hidden="true" />
            {t("common.guests", { count: r.partySize })}
          </span>
          {/* Where the party sits, said once here: the table grid below only marks the choice. */}
          {r.tables && r.tables.length > 0 && (
            <span data-testid="panel-tables" className="inline-flex items-center gap-1.5">
              <MapPinIcon className="size-4" aria-hidden="true" />
              <span className="sr-only">{t(r.tables.length === 1 ? "floor.card.table" : "floor.card.tables")}</span>
              {names(r.tables)}
            </span>
          )}
        </div>
      </SheetDescription>
    </SheetHeader>
  );
}

function PanelDetails({
  reservation: r,
  readOnly,
  onEdit,
  onTrace,
}: {
  reservation: Reservation;
  readOnly: boolean;
  onEdit: () => void;
  onTrace: () => void;
}) {
  const t = useT();
  return (
    <FormSection title={t("reservation.panel.details")} className="first:border-t first:pt-4">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{t("floor.card.service")}</dt>
        <dd className="first-letter:uppercase">{r.service || "—"}</dd>
        <dt className="text-muted-foreground">{t("floor.card.contact")}</dt>
        <dd className="min-w-0 break-words">{r.guest.contact || "—"}</dd>
        <dt className="text-muted-foreground">{t("floor.card.bookedVia")}</dt>
        <dd className="min-w-0 break-words">{r.bookedVia || "—"}</dd>
        {r.reconfirmation && r.reconfirmation !== "none" && (
          <>
            <dt className="text-muted-foreground">{t("floor.card.reconfirmation")}</dt>
            <dd><ReconfirmationPill value={r.reconfirmation} /></dd>
          </>
        )}
        <ReservationAnnotations commentary={r.commentary} variant="details" />
      </dl>
      <div className="flex flex-wrap gap-2 pt-1">
        {!readOnly && ["booked", "seated", "attended"].includes(r.status) && (
          <Button variant="outline" size="sm" onClick={onEdit}>
            <PencilIcon />
            {t("agenda.editDetails")}
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={onTrace}>
          <HistoryIcon />
          {t("agenda.viewTrace")}
        </Button>
      </div>
    </FormSection>
  );
}
