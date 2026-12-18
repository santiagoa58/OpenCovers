import type { MessageKey } from "@/i18n";
import type { Reconfirmation } from "@/lib/api";

export type PrintScope = "day" | "service" | "time";

export const SCOPES: PrintScope[] = ["day", "service", "time"];

export const SCOPE_LABEL: Record<PrintScope, MessageKey> = {
  day: "preshift.print.day",
  service: "preshift.print.serviceOnly",
  time: "preshift.print.atTime",
};

export const RECONFIRMATION: Partial<Record<Reconfirmation, MessageKey>> = {
  requested: "preshift.reconfirmation.requested",
  confirmed: "preshift.reconfirmation.confirmed",
  declined: "preshift.reconfirmation.declined",
  no_answer: "preshift.reconfirmation.noAnswer",
};

export const STATUS_LABEL: Record<string, MessageKey> = {
  booked: "common.status.booked",
  seated: "common.status.seated",
  attended: "common.status.attended",
  cancelled: "common.status.cancelled",
  no_show: "common.status.noShow",
};

/** While the list is being prepared, paper gets the list and nothing else, however printing is started. */
export function enterPrintMode() {
  document.body.classList.add("reservation-print-active");
}

export function exitPrintMode() {
  document.body.classList.remove("reservation-print-active");
}
