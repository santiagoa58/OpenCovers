import { t } from "@/i18n";
import { apiErrorText } from "@/lib/error-message";
import { changedCount, changeKind, refusedOnes, reservationIdsOf, type ToolCall } from "./changes";

/** What is said of a change while its approval is held, and when Undo keeps things as they were. */
export function heldWords(call: ToolCall): { status: string; note: string; kept: string } {
  const kind = changeKind(call);
  if (kind === "cancel") {
    return { status: t("assistant.status.holding"), note: t("assistant.card.holdNote"), kept: t("assistant.hold.kept") };
  }
  if (kind === "cancelMany") {
    return { status: t("assistant.status.holding"), note: t("assistant.card.holdNoteMany"), kept: t("assistant.hold.keptMany") };
  }
  if (kind === "deleteMany") {
    return { status: t("assistant.status.holdingDelete"), note: t("assistant.card.holdNoteDeleteMany"), kept: t("assistant.hold.keptMany") };
  }
  return { status: t("assistant.status.holdingOther"), note: t("assistant.card.holdNoteOther"), kept: t("assistant.hold.keptOther") };
}

/** What became of a held change that was sent without the chat, for a notice: its card is no longer on screen. */
export function sentWords(call: ToolCall): { ok: boolean; words: string } {
  const kind = changeKind(call);
  if (kind === "cancelMany") {
    const left = refusedOnes(call).length;
    if (left > 0) return { ok: false, words: t("assistant.card.cancelManyFailed", { count: left, total: reservationIdsOf(call).length }) };
    return { ok: true, words: t("assistant.done.cancelledMany", { count: changedCount(call) }) };
  }
  if (kind === "deleteMany") {
    const left = refusedOnes(call).length;
    if (left > 0) return { ok: false, words: t("assistant.card.deleteManyFailed", { count: left, total: reservationIdsOf(call).length }) };
    return { ok: true, words: t("assistant.done.deletedMany", { count: changedCount(call) }) };
  }
  if (call.output?.ok !== true) {
    const failed = t(kind === "cancel" ? "agenda.cancelFailed" : "assistant.card.failed");
    return { ok: false, words: apiErrorText(String(call.output?.code)) ?? failed };
  }
  if (kind === "cancel") return { ok: true, words: t("agenda.cancelled") };
  return { ok: true, words: t(kind === "memberRemove" ? "team.removal.simple" : "waitlist.removed") };
}
