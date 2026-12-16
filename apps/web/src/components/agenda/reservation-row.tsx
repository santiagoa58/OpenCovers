import { TableTags } from "@/components/table-tags";
import { cn } from "cn";
import { ArmchairIcon, CheckCheckIcon, ChevronRightIcon, MoreHorizontalIcon } from "lucide-react";
import { PartySize } from "@/components/form-parts";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Pill } from "@/components/pill";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT, type MessageKey } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { guestInitials } from "@/lib/format";
import { parseReservationCommentary } from "@/lib/reservation-commentary";
import { useTimeDisplay } from "@/lib/time-format";
import { StatusBadge } from "./status-badge";

type RowAction =
  | { kind: "status"; labelKey: MessageKey; status: string }
  | { kind: "cancel"; labelKey: MessageKey };

function rowActions(status: string): RowAction[] {
  switch (status) {
    case "booked":
      return [
        { kind: "status", labelKey: "agenda.action.seat", status: "seated" },
        { kind: "status", labelKey: "common.status.noShow", status: "no_show" },
        { kind: "cancel", labelKey: "common.cancel" },
      ];
    case "seated":
      return [
        { kind: "status", labelKey: "agenda.action.undoSeating", status: "booked" },
        { kind: "status", labelKey: "reservation.action.end", status: "attended" },
        { kind: "cancel", labelKey: "common.cancel" },
      ];
    case "attended":
      return [{ kind: "status", labelKey: "agenda.action.undoAttended", status: "seated" }];
    case "no_show":
      return [{ kind: "status", labelKey: "agenda.action.undoNoShow", status: "booked" }];
    default:
      return [];
  }
}

export function ReservationRow({
  reservation,
  tableNames,
  onAssign,
  onCancel,
  onStatus,
  onEdit,
  onTrace,
  onOpen,
  needsNewTable = false,
  readOnly = false,
}: {
  reservation: Reservation;
  tableNames: Map<string, string>;
  onAssign: () => void;
  onCancel: () => void;
  onStatus: (status: string) => void;
  onEdit: () => void;
  onTrace: () => void;
  /** Opens the reservation panel: the whole row is its target. */
  onOpen: () => void;
  /** The floor layout on at its time does not offer its tables. */
  needsNewTable?: boolean;
  readOnly?: boolean;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const actions = rowActions(reservation.status);
  const canEdit = ["booked", "seated", "attended"].includes(reservation.status);
  const canAssign = ["booked", "seated"].includes(reservation.status);
  const tableIds = reservation.tables ?? [];
  const partyMembers = parseReservationCommentary(reservation.commentary).members;

  const finished = reservation.status === "cancelled" || reservation.status === "no_show";
  const guestLabel = reservation.guest.name || t("agenda.rowGuestless");
  // The one thing staff most often do next, a tap away: seat an arrival, end a visit.
  const quick: { labelKey: MessageKey; status: string; icon: typeof ArmchairIcon } | null = readOnly
    ? null
    : reservation.status === "booked"
      ? { labelKey: "agenda.action.seat", status: "seated", icon: ArmchairIcon }
      : reservation.status === "seated"
        ? { labelKey: "reservation.action.endShort", status: "attended", icon: CheckCheckIcon }
        : null;

  return (
    <li
      data-slot="reservation-row"
      className={cn(
        // Narrow in text terms: the time and the actions share the first line and the name gets a whole line under it.
        // The one-line table layout depends on the width of the list, not of the window: a sidebar or the assistant
        // beside the agenda takes room the window still has.
        "relative grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 max-xs:grid-cols-[minmax(0,1fr)_auto] transition-colors hover:bg-muted/40 has-[[data-row-open]:focus-visible]:bg-accent/60 @4xl/agenda:grid-cols-[4rem_minmax(10rem,1fr)_4.5rem_9rem_8rem_9.5rem] @4xl/agenda:gap-x-4",
        finished && "text-muted-foreground",
      )}
    >
      <div className="font-display text-xl tabular-nums">{displayTime(reservation.time)}</div>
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
      <div className="relative z-[1] flex items-center justify-end gap-1 max-xs:col-start-2 max-xs:row-start-1 max-2xs:col-span-2 max-2xs:col-start-1 max-2xs:row-start-4 @4xl/agenda:order-last">
        {quick && (
          <Button
            size="sm"
            variant={quick.status === "seated" ? "default" : "outline"}
            className="min-w-[4.75rem] max-2xs:flex-1"
            aria-label={t(quick.status === "seated" ? "agenda.seatNamed" : "agenda.endNamed", { name: guestLabel })}
            onClick={() => onStatus(quick.status)}
          >
            <quick.icon />
            {t(quick.labelKey)}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={t("agenda.rowActionsFor", { time: displayTime(reservation.time), name: guestLabel })}>
              <MoreHorizontalIcon className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {actions.map((action) => (
              <DropdownMenuItem
                key={action.labelKey}
                onSelect={() => {
                   if (action.kind === "cancel") {
                     onCancel();
                     return;
                   }
                   onStatus(action.status);
                 }}
              >
                {t(action.labelKey)}
              </DropdownMenuItem>
            ))}
            {canAssign && (
              <DropdownMenuItem onSelect={onAssign}>
                {tableIds.length > 0 ? t("agenda.changeTables") : t("agenda.assignTables")}
              </DropdownMenuItem>
            )}
            {canEdit && (
              <DropdownMenuItem onSelect={onEdit}>{t("agenda.editDetails")}</DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={onTrace}>{t("agenda.viewTrace")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="col-span-3 col-start-1 flex flex-wrap items-center gap-x-3 gap-y-2 pl-[calc(3.5rem+0.75rem)] max-xs:col-span-2 max-xs:row-start-3 max-xs:pl-0 @4xl/agenda:contents">
        <PartySize count={reservation.partySize} className="gap-1.5 text-sm text-muted-foreground" />
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <ReservationTables tableIds={tableIds} tableNames={tableNames} canAssign={canAssign} />
          {needsNewTable &&
            (readOnly ? (
              <Pill tone="warning">{t("agenda.needsNewTable")}</Pill>
            ) : (
              <button
                type="button"
                aria-label={t("agenda.changeTablesNamed", { name: guestLabel })}
                onClick={onAssign}
                className="relative z-[1] inline-flex min-h-11 items-center gap-1 rounded-lg border border-warning/50 bg-warning-soft px-2.5 text-left text-xs font-semibold text-warning outline-none hover:border-warning focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:min-h-8"
              >
                {t("agenda.needsNewTable")}
                <ChevronRightIcon aria-hidden="true" className="size-3.5 shrink-0" />
              </button>
            ))}
        </span>
        <StatusBadge status={reservation.status} />
      </div>
    </li>
  );
}

function ReservationTables({
  tableIds,
  tableNames,
  canAssign,
}: {
  tableIds: string[];
  tableNames: Map<string, string>;
  canAssign: boolean;
}) {
  const t = useT();
  if (tableIds.length !== 0) return <TableTags names={tableIds.map((id) => tableNames.get(id) ?? id)} />;
  if (!canAssign) return <span className="text-muted-foreground">—</span>;
  return (
    <Pill tone="danger" className="px-2 py-0.5">{t("agenda.unassigned")}</Pill>
  );
}
