import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArmchairIcon, ArrowRightLeftIcon, CheckCheckIcon, XIcon } from "lucide-react";
import { StatusBadge } from "@/components/agenda/status-badge";
import { ReconfirmationPill } from "@/components/preshift/reconfirmation-pill";
import { ReservationAnnotations } from "@/components/reservation/reservation-annotations";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type Reservation } from "@/lib/api";
import { useT } from "@/i18n";
import { longDate } from "@/lib/date";
import { useTimeDisplay } from "@/lib/time-format";
import { guestsText } from "./guests-text";
import { FieldMessage } from "@/components/form-parts";

const OPEN_DELAY = 250;
const CLOSE_DELAY = 150;
const STALE_MS = 15_000;
const GC_MS = 60_000;

interface CardTable {
  id: string;
  name: string;
  reservationId?: string;
  partySize?: number;
  guestName?: string;
  until?: string;
  overdue?: boolean;
}

/**
 * Wraps one table node of the floor plan (the single child, which keeps its own layout, drag and
 * click behaviour) and shows the reservation behind an occupied table in a small card.
 *
 * One controlled popover serves every input: mouse hover (after a short delay), keyboard focus,
 * Enter on the focused table (also moves focus into the card) and a tap on touch screens.
 * Dragging the table closes the card and keeps it closed until the drag ends.
 */
export function FloorTableCard({
  venueId,
  table,
  tableNames,
  enabled,
  onMoveRequest,
  onOpen,
  onQuickStatus,
  children,
}: {
  venueId?: string;
  table: CardTable;
  tableNames: Record<string, string>;
  enabled: boolean;
  /** Adds a "Move to…" button to the card, which closes it and calls this. */
  onMoveRequest?: () => void;
  /** A click, a tap or Enter on the table: open the reservation, where everything can be done. */
  onOpen?: () => void;
  /** Adds the one-tap action to the card: seat the party that is due, or end the visit of the one seated. */
  onQuickStatus?: (status: "seated" | "attended") => void;
  children: ReactElement;
}) {
  const t = useT();
  const reservationId = table.reservationId;
  const active = enabled && Boolean(venueId) && Boolean(reservationId);
  const [open, setOpen] = useState(false);
  const contentId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dragging = useRef(false);
  const focusCard = useRef(false);
  const lastPointer = useRef("mouse");

  useEffect(() => () => clearTimeout(timer.current), []);

  if (!active) return children;

  function schedule(next: boolean, delay: number) {
    clearTimeout(timer.current);
    if (next && dragging.current) return;
    timer.current = setTimeout(() => setOpen(next), delay);
  }

  function show() {
    clearTimeout(timer.current);
    if (!dragging.current) setOpen(true);
  }

  function hide() {
    clearTimeout(timer.current);
    focusCard.current = false;
    setOpen(false);
  }

  const inCard = (node: EventTarget | null) =>
    node instanceof Node && Boolean(contentRef.current?.contains(node));

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) show();
        else hide();
      }}
    >
      <PopoverAnchor
        asChild
        data-table-card-anchor=""
        aria-describedby={open ? contentId : undefined}
        onPointerEnter={(e: React.PointerEvent) => {
          lastPointer.current = e.pointerType;
          if (e.pointerType === "mouse") schedule(true, OPEN_DELAY);
        }}
        onPointerLeave={(e: React.PointerEvent) => {
          if (e.pointerType === "mouse") schedule(false, CLOSE_DELAY);
        }}
        onPointerDown={(e: React.PointerEvent) => {
          lastPointer.current = e.pointerType;
        }}
        onClick={() => {
          // With somewhere to open, a click or a tap goes there; the card is the glance before it.
          if (onOpen) {
            hide();
            onOpen();
            return;
          }
          // A mouse click already has the card open from hover; only touch and pen toggle on tap.
          if (lastPointer.current === "mouse") return;
          if (open) hide();
          else show();
        }}
        onFocus={(e: React.FocusEvent) => {
          let visible = true;
          try {
            visible = e.currentTarget.matches(":focus-visible");
          } catch {
            // Browsers without :focus-visible support: treat focus as keyboard focus.
          }
          if (visible) show();
        }}
        onBlur={(e: React.FocusEvent) => {
          if (!inCard(e.relatedTarget)) hide();
        }}
        onKeyDown={(e: React.KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (onOpen) {
              hide();
              onOpen();
              return;
            }
            focusCard.current = true;
            if (open) contentRef.current?.focus();
            else show();
          }
        }}
        onDragStart={() => {
          dragging.current = true;
          hide();
        }}
        onDragEnd={() => {
          dragging.current = false;
        }}
      >
        {children}
      </PopoverAnchor>
      <PopoverContent
        id={contentId}
        ref={contentRef}
        side="top"
        aria-label={t("floor.card.label", { name: table.guestName || table.name })}
        onOpenAutoFocus={(e) => {
          if (!focusCard.current) e.preventDefault();
        }}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => {
          // A tap on a table is handled by that table (toggle), not by outside-dismiss.
          if (e.target instanceof Element && e.target.closest("[data-table-card-anchor]")) e.preventDefault();
        }}
        onPointerEnter={() => clearTimeout(timer.current)}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") schedule(false, CLOSE_DELAY);
        }}
        onBlur={(e) => {
          if (!inCard(e.relatedTarget) && !(e.relatedTarget instanceof Element && e.relatedTarget.closest("[data-table-card-anchor]"))) {
            hide();
          }
        }}
      >
        <CardBody
          venueId={venueId as string}
          reservationId={reservationId as string}
          table={table}
          tableNames={tableNames}
          open={open}
          onClose={hide}
          onMoveRequest={
            onMoveRequest
              ? () => {
                  hide();
                  onMoveRequest();
                }
              : undefined
          }
          onOpen={
            onOpen
              ? () => {
                  hide();
                  onOpen();
                }
              : undefined
          }
          onQuickStatus={
            onQuickStatus
              ? (status) => {
                  hide();
                  onQuickStatus(status);
                }
              : undefined
          }
        />
      </PopoverContent>
    </Popover>
  );
}

function CardBody({
  venueId,
  reservationId,
  table,
  tableNames,
  open,
  onClose,
  onMoveRequest,
  onOpen,
  onQuickStatus,
}: {
  venueId: string;
  reservationId: string;
  table: CardTable;
  tableNames: Record<string, string>;
  open: boolean;
  onClose: () => void;
  onMoveRequest?: () => void;
  onOpen?: () => void;
  onQuickStatus?: (status: "seated" | "attended") => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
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
        <Button type="button" variant="ghost" size="icon" className="-mt-3 -mr-3 shrink-0 sm:-mt-1 sm:-mr-1 sm:size-7" aria-label={t("common.close")} onClick={onClose}>
          <XIcon className="size-4" />
        </Button>
      </div>

      {isError ? (
        <FieldMessage>
          {t("floor.card.loadFailed")}
        </FieldMessage>
      ) : isPending || !r ? (
        <div data-testid="card-loading" role="status" aria-label={t("floor.card.loading")} className="space-y-2">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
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
      )}

      {(onQuickStatus || onMoveRequest || onOpen) && (
        <div className="grid grid-cols-2 gap-2">
          {onQuickStatus && r?.status === "booked" && (
            <Button type="button" size="sm" className="col-span-2" onClick={() => onQuickStatus("seated")}>
              <ArmchairIcon className="size-4" /> {t("agenda.action.seat")}
            </Button>
          )}
          {onQuickStatus && r?.status === "seated" && (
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
