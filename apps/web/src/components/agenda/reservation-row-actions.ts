import { ArmchairIcon, CheckCheckIcon } from "lucide-react";
import type { MessageKey } from "@/i18n";
import { noShowDue, seatableNow } from "@/lib/reservation-due";

export type RowAction =
  | { kind: "status"; labelKey: MessageKey; status: string }
  | { kind: "cancel"; labelKey: MessageKey };

type Row = { status: string; date: string; time: string };

/** What the row's menu offers. Seat waits for the party's day, and No-show for its time. */
export function rowActions(reservation: Row): RowAction[] {
  switch (reservation.status) {
    case "booked":
      return [
        ...(seatableNow(reservation) ? [{ kind: "status", labelKey: "agenda.action.seat", status: "seated" } as const] : []),
        ...(noShowDue(reservation) ? [{ kind: "status", labelKey: "common.status.noShow", status: "no_show" } as const] : []),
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

export type QuickAction = { labelKey: MessageKey; status: string; icon: typeof ArmchairIcon };

/** The one thing staff most often do next, a tap away: seat an arrival, end a visit. */
export function quickAction(reservation: Row, readOnly: boolean): QuickAction | null {
  const { status } = reservation;
  if (readOnly) return null;
  if (status === "booked" && seatableNow(reservation)) return { labelKey: "agenda.action.seat", status: "seated", icon: ArmchairIcon };
  if (status === "seated") return { labelKey: "reservation.action.endShort", status: "attended", icon: CheckCheckIcon };
  return null;
}

export function canEditReservation(status: string): boolean {
  return ["booked", "seated", "attended"].includes(status);
}

export function canAssignTables(status: string): boolean {
  return ["booked", "seated"].includes(status);
}
