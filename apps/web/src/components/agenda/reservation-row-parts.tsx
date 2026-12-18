import { cn } from "cn";
import { ChevronRightIcon, MoreHorizontalIcon } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PartySize } from "@/components/form-parts";
import { Pill } from "@/components/pill";
import { NeedsTablePill } from "@/components/seating-plan/needs-table-pill";
import { TableTags } from "@/components/table-tags";
import { useT } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { guestInitials } from "@/lib/format";
import { parseReservationCommentary } from "@/lib/reservation-commentary";
import { useTimeDisplay, useTwelveHour } from "@/lib/time-format";
import { canAssignTables, canEditReservation, quickAction, rowActions, type RowAction } from "./reservation-row-actions";
import { StatusBadge } from "./status-badge";

/** What a row can ask for; the agenda decides what each one does. */
export type RowHandlers = {
  onAssign: () => void;
  onCancel: () => void;
  onStatus: (status: string) => void;
  onEdit: () => void;
  onTrace: () => void;
  /** Offered only where the reservation can be deleted and the person may delete it. */
  onDelete?: () => void;
};

// TODO(phone): The guest contact is hidden below the sm width (max-sm:hidden) and 12px above it, so on a phone the
// number to call is only in the reservation panel. The party members line is also 12px. Show the contact at 14px.
export function RowGuest({ reservation, guestLabel, onOpen }: { reservation: Reservation; guestLabel: string; onOpen: () => void }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const partyMembers = parseReservationCommentary(reservation.commentary).members;
  return (
    <div className="flex min-w-0 items-center gap-3 max-xs:col-span-2 max-xs:row-start-2">
      <Avatar className="size-9 max-sm:hidden">
        <AvatarFallback className="text-xs">{guestInitials(reservation.guest.name)}</AvatarFallback>
      </Avatar>
      <div className="min-w-0">
        {/* The button's hit area is the whole row; the controls on the right sit above it. */}
        <button
          type="button"
          data-row-open=""
          onClick={onOpen}
          aria-label={t("agenda.openReservation", { time: displayTime(reservation.time), name: guestLabel })}
          className="block max-w-full text-left font-medium outline-none after:absolute after:inset-0 after:content-[''] max-sm:line-clamp-2 max-sm:leading-snug max-sm:break-words sm:truncate"
        >
          {reservation.guest.name || "—"}
        </button>
        {reservation.guest.contact && (
          <div className="truncate text-xs text-muted-foreground max-sm:hidden">{reservation.guest.contact}</div>
        )}
        {partyMembers && (
          <div className="line-clamp-2 text-xs leading-snug text-muted-foreground" title={partyMembers}>
            {t("reservation.annotation.members")}: {partyMembers}
          </div>
        )}
      </div>
    </div>
  );
}

export function RowControls({
  reservation,
  guestLabel,
  readOnly,
  handlers,
}: {
  reservation: Reservation;
  guestLabel: string;
  readOnly: boolean;
  handlers: RowHandlers;
}) {
  const t = useT();
  const quick = quickAction(reservation, readOnly);
  return (
    <div className="relative z-[1] flex items-center justify-end gap-1 max-xs:col-start-2 max-xs:row-start-1 max-2xs:col-span-2 max-2xs:col-start-1 max-2xs:row-start-4 @4xl/agenda:order-last">
      {quick && (
        <Button
          size="sm"
          // One per row: filled softly, so a list of them does not shout over the screen's own main button.
          variant={quick.status === "seated" ? "secondary" : "outline"}
          className="min-w-[4.75rem] max-2xs:flex-1"
          aria-label={t(quick.status === "seated" ? "agenda.seatNamed" : "agenda.endNamed", { name: guestLabel })}
          onClick={() => handlers.onStatus(quick.status)}
        >
          <quick.icon />
          {t(quick.labelKey)}
        </Button>
      )}
      <RowMenu reservation={reservation} guestLabel={guestLabel} handlers={handlers} />
    </div>
  );
}

function RowMenu({ reservation, guestLabel, handlers }: { reservation: Reservation; guestLabel: string; handlers: RowHandlers }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const hasTables = (reservation.tables ?? []).length > 0;
  const runAction = (action: RowAction) => {
    if (action.kind === "cancel") handlers.onCancel();
    else handlers.onStatus(action.status);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t("agenda.rowActionsFor", { time: displayTime(reservation.time), name: guestLabel })}>
          <MoreHorizontalIcon className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {rowActions(reservation).map((action) => (
          <DropdownMenuItem key={action.labelKey} onSelect={() => runAction(action)}>
            {t(action.labelKey)}
          </DropdownMenuItem>
        ))}
        {canAssignTables(reservation.status) && (
          <DropdownMenuItem onSelect={handlers.onAssign}>
            {hasTables ? t("agenda.changeTables") : t("agenda.assignTables")}
          </DropdownMenuItem>
        )}
        {canEditReservation(reservation.status) && (
          <DropdownMenuItem onSelect={handlers.onEdit}>{t("agenda.editDetails")}</DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={handlers.onTrace}>{t("agenda.viewTrace")}</DropdownMenuItem>
        {handlers.onDelete && (
          <DropdownMenuItem onSelect={handlers.onDelete}>{t("agenda.action.delete")}</DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RowDetails({
  reservation,
  guestLabel,
  tableNames,
  needsNewTable,
  readOnly,
  onAssign,
}: {
  reservation: Reservation;
  guestLabel: string;
  tableNames: Map<string, string>;
  needsNewTable: boolean;
  readOnly: boolean;
  onAssign: () => void;
}) {
  // Under the guest's name, which starts after the column of times.
  const twelveHour = useTwelveHour();
  return (
    <div className={cn("col-span-3 col-start-1 flex flex-wrap items-center gap-x-3 gap-y-2 max-xs:col-span-2 max-xs:row-start-3 max-xs:pl-0 @4xl/agenda:contents", twelveHour ? "pl-[calc(5.5rem+0.75rem)]" : "pl-[calc(3.5rem+0.75rem)]")}>
      <PartySize count={reservation.partySize} className="gap-1.5 text-sm text-muted-foreground" />
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <ReservationTables reservation={reservation} guestLabel={guestLabel} tableNames={tableNames} />
        {needsNewTable && <NeedsNewTable guestLabel={guestLabel} readOnly={readOnly} onAssign={onAssign} />}
      </span>
      <StatusBadge status={reservation.status} />
    </div>
  );
}

function NeedsNewTable({ guestLabel, readOnly, onAssign }: { guestLabel: string; readOnly: boolean; onAssign: () => void }) {
  const t = useT();
  if (readOnly) return <Pill tone="warning">{t("agenda.needsNewTable")}</Pill>;
  return (
    <button
      type="button"
      aria-label={t("agenda.changeTablesNamed", { name: guestLabel })}
      onClick={onAssign}
      className="relative z-[1] inline-flex min-h-11 items-center gap-1 rounded-lg border border-warning/50 bg-warning-soft px-2.5 text-left text-xs font-semibold text-warning press outline-none hover:border-warning focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:min-h-8"
    >
      {t("agenda.needsNewTable")}
      <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0" />
    </button>
  );
}

function ReservationTables({
  reservation,
  guestLabel,
  tableNames,
}: {
  reservation: Reservation;
  guestLabel: string;
  tableNames: Map<string, string>;
}) {
  const tableIds = reservation.tables ?? [];
  if (tableIds.length !== 0) {
    return <TableTags names={tableIds.map((id) => tableNames.get(id) ?? id)} />;
  }
  if (!canAssignTables(reservation.status)) return <span className="text-muted-foreground">—</span>;
  return <NeedsTablePill date={reservation.date} name={guestLabel} />;
}
