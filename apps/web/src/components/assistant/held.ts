import { t } from "@/i18n";
import { changeKind, reservationIdsOf, type ToolCall } from "./changes";

/** What is said of a change while its approval is held, when Undo keeps things as they were, and once it was sent. */
export function heldWords(call: ToolCall): { status: string; note: string; kept: string; sent: string; failed: string } {
  const kind = changeKind(call);
  const count = reservationIdsOf(call).length;
  if (kind === "cancel") {
    return {
      status: t("assistant.status.holding"),
      note: t("assistant.card.holdNote"),
      kept: t("assistant.hold.kept"),
      sent: t("agenda.cancelled"),
      failed: t("agenda.cancelFailed"),
    };
  }
  if (kind === "cancelMany") {
    return {
      status: t("assistant.status.holding"),
      note: t("assistant.card.holdNoteMany"),
      kept: t("assistant.hold.keptMany"),
      sent: t("assistant.done.cancelledMany", { count }),
      failed: t("assistant.card.cancelManyFailed"),
    };
  }
  return {
    status: t("assistant.status.holdingOther"),
    note: t("assistant.card.holdNoteOther"),
    kept: t("assistant.hold.keptOther"),
    sent: t(kind === "memberRemove" ? "team.removal.simple" : "waitlist.removed"),
    failed: t("assistant.card.failed"),
  };
}
