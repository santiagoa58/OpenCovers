import { cn } from "cn";
import { useQuery } from "@tanstack/react-query";
import { ArmchairIcon, ArrowRightLeftIcon, CheckCheckIcon, XIcon } from "lucide-react";
import { StatusBadge } from "@/components/agenda/status-badge";
import { FieldMessage } from "@/components/form-parts";
import { ReconfirmationPill } from "@/components/preshift/reconfirmation-pill";
import { ReservationAnnotations } from "@/components/reservation/reservation-annotations";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useArrival } from "@/components/ui/use-arrival";
import { useT } from "@/i18n";
import { api, type Reservation } from "@/lib/api";
import { longDate } from "@/lib/date";
import { seatableNow } from "@/lib/reservation-due";
import { useTimeDisplay } from "@/lib/time-format";
import { guestsText } from "./guests-text";

const STALE_MS = 15_000;
const GC_MS = 60_000;

/** What the card knows of the table before the reservation has loaded. */
export interface CardTable {
  id: string;
  name: string;
  reservationId?: string;
  partySize?: number;
  guestName?: string;
  until?: string;
  overdue?: boolean;
}

/** What the card offers. Each one closes the card first. */
export interface CardActions {
  onClose: () => void;
  onMoveRequest?: () => void;
  onOpen?: () => void;
  onQuickStatus?: (status: "seated" | "attended") => void;
}

/** The reservation behind an occupied table, loaded when the card opens, and what can be done with it from here. */
export function TableCardBody({
  venueId,
  reservationId,
  table,
  tableNames,
  open,
  actions,
}: {
  venueId: string;
  reservationId: string;
  table: CardTable;
  tableNames: Record<string, string>;
  open: boolean;
  actions: CardActions;
}) {
  const t = useT();
  const { data, isPending, isError } = useQuery({
    queryKey: ["reservation", venueId, reservationId],
    queryFn: () => api.getReservation(venueId, reservationId),
    enabled: open,
    staleTime: STALE_MS,
    gcTime: GC_MS,
    retry: false,
  });
  const r: Reservation | undefined = data;
  const name = r?.guest.name || table.guestName || "—";
  const party = r?.partySize ?? table.partySize;

  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-display text-lg leading-tight">{name}</p>
          <p className="text-muted-foreground">
            {t("floor.card.summary", { guests: guestsText(party), table: table.name })}
          </p>
        </div>
        <Button type="button" variant="ghost" size="icon" className="-mt-3 -mr-3 shrink-0 sm:-mt-1 sm:-mr-1 sm:size-7" aria-label={t("common.close")} onClick={actions.onClose}>
          <XIcon className="size-4" />
        </Button>
      </div>

      <CardDetails reservation={r} loading={isPending} failed={isError} table={table} tableNames={tableNames} />

      <CardButtons status={r && !seatableNow(r) ? undefined : r?.status} actions={actions} />
    </div>
  );
}

function CardDetails({
  reservation: r,
  loading,
  failed,
  table,
  tableNames,
}: {
  reservation: Reservation | undefined;
  loading: boolean;
  failed: boolean;
  table: CardTable;
  tableNames: Record<string, string>;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const arrival = useArrival(loading || !r);
  if (failed) return <FieldMessage>{t("floor.card.loadFailed")}</FieldMessage>;
  if (loading || !r) {
    return (
      <div data-testid="card-loading" role="status" aria-label={t("floor.card.loading")} className="space-y-2">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    );
  }
  return (
    <dl className={cn("grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5", arrival)}>
      <Row label={t("floor.card.when")}>
        {longDate(r.date)} · {displayTime(r.time)}
      </Row>
      {table.until && (
        <Row label={t("floor.card.until")}>
          <span className={table.overdue ? "font-medium text-destructive" : undefined}>
            {table.overdue ? t("floor.card.overdue", { time: displayTime(table.until) }) : displayTime(table.until)}
          </span>
        </Row>
      )}
      <Row label={t("floor.card.service")}>{r.service || "—"}</Row>
      <Row label={t("floor.card.status")}>
        <StatusBadge status={r.status} />
      </Row>
      <Row label={t("floor.card.tables")}>
        {(r.tables ?? []).map((id) => tableNames[id] ?? t("floor.card.table")).join(", ") || "—"}
      </Row>
      <Row label={t("floor.card.contact")}>{r.guest.contact || "—"}</Row>
      <Row label={t("floor.card.bookedVia")}>{r.bookedVia || "—"}</Row>
      {r.reconfirmation && r.reconfirmation !== "none" && (
        <Row label={t("floor.card.reconfirmation")}>
          <ReconfirmationPill value={r.reconfirmation} />
        </Row>
      )}
      <ReservationAnnotations commentary={r.commentary} variant="details" />
    </dl>
  );
}

function CardButtons({ status, actions }: { status: Reservation["status"] | undefined; actions: CardActions }) {
  const t = useT();
  const { onQuickStatus, onMoveRequest, onOpen } = actions;
  if (!onQuickStatus && !onMoveRequest && !onOpen) return null;
  return (
    <div className="grid grid-cols-2 gap-2">
      {onQuickStatus && status === "booked" && (
        <Button type="button" size="sm" className="col-span-2" onClick={() => onQuickStatus("seated")}>
          <ArmchairIcon className="size-4" /> {t("agenda.action.seat")}
        </Button>
      )}
      {onQuickStatus && status === "seated" && (
        <Button type="button" size="sm" className="col-span-2" onClick={() => onQuickStatus("attended")}>
          <CheckCheckIcon className="size-4" /> {t("reservation.action.end")}
        </Button>
      )}
      {onMoveRequest && (
        <Button type="button" variant="outline" size="sm" className={onOpen ? undefined : "col-span-2"} onClick={onMoveRequest}>
          <ArrowRightLeftIcon className="size-4" /> {t("floor.card.move")}
        </Button>
      )}
      {onOpen && (
        <Button type="button" variant="outline" size="sm" className={onMoveRequest ? undefined : "col-span-2"} onClick={onOpen}>
          {t("floor.card.open")}
        </Button>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}
