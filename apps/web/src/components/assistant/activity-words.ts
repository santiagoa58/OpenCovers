import { viewLabel } from "@/components/layout/nav-items";
import type { MessageKey, Translate } from "@/i18n";
import { SCREENS } from "./app-tools";
import { shortDate, text, type ToolCall } from "./changes";
import { isPlanTool } from "./plan-tools";

const ACTIVITY: Record<string, MessageKey> = {
  explainTime: "assistant.activity.explainTime",
  getSettings: "assistant.activity.getSettings",
  listTeam: "assistant.activity.listTeam",
  getLayouts: "assistant.activity.getLayouts",
  getReservation: "assistant.activity.getReservation",
  getFloorStatus: "assistant.activity.getFloorStatus",
  findFreeTables: "assistant.activity.findFreeTables",
  checkDay: "assistant.activity.checkDay",
  getAvailableTimes: "assistant.activity.getAvailableTimes",
  listTables: "assistant.activity.listTables",
  listServices: "assistant.activity.listServices",
  listWaitlist: "assistant.activity.listWaitlist",
  openSeatingPlan: "assistant.activity.openSeatingPlan",
  readSeatingPlan: "assistant.activity.readSeatingPlan",
  editSeatingPlan: "assistant.activity.editSeatingPlan",
  suggestSeatingPlan: "assistant.activity.suggestSeatingPlan",
  setSeatingRules: "assistant.activity.setSeatingRules",
  reportGuestList: "assistant.activity.reportGuestList",
  discardSeatingPlan: "assistant.activity.discardSeatingPlan",
  readApp: "assistant.activity.readApp",
  describeApp: "assistant.activity.describeApp",
};

/** What a failed lookup says. */
function failedKey(call: ToolCall): MessageKey {
  // TODO(assistant): a refused plan call (code and `about` in its output, such as table_not_found or
  // changed_by_a_colleague) always reads "Couldn't do that in the seating plan", so the person cannot see which
  // party or table was the problem unless the model explains it. Show the reason from the output.
  if (isPlanTool(call.name)) return "assistant.activity.planFailed";
  return call.name === "openScreen" ? "assistant.activity.screenFailed" : "assistant.activity.failed";
}

/** The days a search of reservations looked at, in words. */
function reservationsWords(call: ToolCall, today: string, t: Translate): string {
  const name = text(call.input.name);
  if (name) return t("assistant.activity.findReservations", { name });
  // The server says which days it looked at when the call left them open.
  const from = text(call.output?.dateFrom) ?? text(call.input.dateFrom) ?? today;
  const to = text(call.output?.dateTo) ?? text(call.input.dateTo);
  if (from === to) return from === today ? t("assistant.activity.reservationsToday") : t("assistant.activity.reservationsOn", { date: shortDate(from) });
  if (to) return t("assistant.activity.reservationsBetween", { from: shortDate(from), to: shortDate(to) });
  return from === today ? t("assistant.activity.reservationsUpcoming") : t("assistant.activity.reservationsFrom", { date: shortDate(from) });
}

/** One line for something the assistant read: enough to see what an answer rests on. */
export function lookupWords(call: ToolCall, failed: boolean, today: string, t: Translate): string {
  if (failed) return t(failedKey(call));
  if (call.name === "findReservations") return reservationsWords(call, today, t);
  if (call.name === "openScreen") {
    const view = SCREENS[String(call.input.screen)]?.view;
    return view ? t("assistant.activity.openScreen", { screen: viewLabel(view) }) : t("assistant.activity.other");
  }
  return t(ACTIVITY[call.name] ?? "assistant.activity.other");
}
