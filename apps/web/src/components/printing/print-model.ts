import type { MessageKey } from "@/i18n";
import type { Reconfirmation } from "@/lib/api";

export type PrintScope = "day" | "service" | "time";

export const SCOPES: PrintScope[] = ["day", "service", "time"];

export const SCOPE_LABEL: Record<PrintScope, MessageKey> = {
  day: "preshift.print.day",
  service: "preshift.print.serviceOnly",
  time: "preshift.print.atTime",
};

/** The bookings that are off the list unless asked for. */
export const EXCLUDED = new Set(["cancelled", "no_show"]);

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

export function exitPrintMode() {
  document.body.classList.remove("reservation-print-active");
  window.removeEventListener("afterprint", exitPrintMode);
}

/** Turns the page into its print layout, and back once the browser is done printing. */
export function startPrint() {
  document.body.classList.add("reservation-print-active");
  window.addEventListener("afterprint", exitPrintMode, { once: true });
  try {
    window.print();
  } catch (error) {
    exitPrintMode();
    throw error;
  }
}
