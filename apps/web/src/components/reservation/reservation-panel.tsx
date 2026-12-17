import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { InlineAlert } from "@/components/inline-alert";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { useArrival } from "@/components/ui/use-arrival";
import { useT } from "@/i18n";
import { api, type Reservation } from "@/lib/api";
import { useAssistantStore } from "@/stores/assistant-store";
import { PanelContent } from "./panel-content";

/**
 * One reservation and everything staff do to it, in one place: seat it, end the visit, mark a no-show, cancel,
 * choose or change its tables, edit its details and read its history. Opened from an agenda row or a table of the
 * floor plan, so nobody has to leave the screen they are working on.
 */
export function ReservationPanel({
  venueId,
  reservationId,
  onClose,
  onMoveOnFloor,
  readOnly = false,
}: {
  venueId: string;
  reservationId: string | null;
  onClose: () => void;
  /** On the floor plan: pick the new table by tapping it on the plan. */
  onMoveOnFloor?: (reservation: Reservation) => void;
  readOnly?: boolean;
}) {
  // While the sheet slides away it still shows the reservation it held, so it does not shrink on its way out.
  const [shownId, setShownId] = useState(reservationId);
  if (reservationId !== null && reservationId !== shownId) setShownId(reservationId);
  const { data, isPending, isError } = useQuery({
    queryKey: ["reservation", venueId, shownId],
    queryFn: () => api.getReservation(venueId, shownId as string),
    enabled: reservationId !== null,
  });
  const reservation = shownId !== null && data?.id === shownId ? data : undefined;
  const arrival = useArrival(reservation === undefined, shownId);
  // The assistant hears which reservation is open, so "this party" is this one.
  const setOpenReservation = useAssistantStore((state) => state.setOpenReservation);
  useEffect(() => {
    if (reservationId === null) return;
    setOpenReservation(reservationId);
    return () => setOpenReservation(null);
  }, [reservationId, setOpenReservation]);

  return (
    <Sheet open={reservationId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent aria-describedby={undefined}>
        {reservation ? (
          <PanelContent
            key={reservation.id}
            venueId={venueId}
            reservation={reservation}
            onClose={onClose}
            onMoveOnFloor={onMoveOnFloor}
            readOnly={readOnly}
            className={arrival}
          />
        ) : (
          <PanelPlaceholder isError={isError} isPending={isPending} />
        )}
      </SheetContent>
    </Sheet>
  );
}

/** What the sheet holds while the reservation is not there yet: a skeleton, or why it will not come. */
function PanelPlaceholder({ isError, isPending }: { isError: boolean; isPending: boolean }) {
  const t = useT();
  return (
    <>
      <SheetHeader>
        <SheetTitle>{t("reservation.panel.title")}</SheetTitle>
      </SheetHeader>
      <SheetBody>
        {isError && <InlineAlert>{t("floor.card.loadFailed")}</InlineAlert>}
        {!isError && isPending && (
          <div role="status" aria-label={t("floor.card.loading")} className="space-y-3">
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-24 w-full" />
          </div>
        )}
      </SheetBody>
    </>
  );
}
