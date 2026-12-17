import { t } from "@/i18n";
import { isApiError } from "@/lib/error-message";
import type { Consent } from "@/lib/api";
import { refusalOf, type Refusal, type RefusalFix } from "./refusal";

export interface WalkInValues {
  name: string;
  contact: string;
  consent: Consent;
}

export const EMPTY_WALK_IN: WalkInValues = { name: "", contact: "", consent: "unknown" };

/** The engine's refusal in the words of this form: what stopped the seating and what the host can do next. */
export function walkInRefusal(err: unknown, tableName: string | undefined, guests: string, canWaitlist: boolean): Refusal {
  const full = isApiError(err, "slot_taken") || isApiError(err, "no_suitable_table");
  if (full && tableName) {
    return { title: t("reservation.refused.walkIn.tableTaken", { table: tableName }), reason: t("reservation.refused.walkIn.tableTakenReason"), fixes: ["anyTable"] };
  }
  if (full) {
    return { title: t("reservation.refused.walkIn.noneFree"), reason: t("reservation.refused.walkIn.noneFreeReason", { guests }), fixes: canWaitlist ? ["waitlist"] : [] };
  }
  if (isApiError(err, "party_size_too_large") && tableName) {
    return {
      title: t("reservation.refused.walkIn.tableSmall", { table: tableName }),
      reason: t("reservation.refused.walkIn.tableSmallReason", { table: tableName, guests }),
      fixes: ["anyTable"],
    };
  }
  if (isApiError(err, "outside_hours")) {
    return { title: t("reservation.refused.walkIn.closed"), reason: t("reservation.refused.walkIn.closedReason"), fixes: [] };
  }
  const refused = refusalOf(err, t("reservation.refused.notSeated"));
  return isApiError(err, "table_unavailable") ? { ...refused, fixes: ["anyTable"] } : refused;
}

/** The label of each button that offers a way out of a refusal. */
export function fixLabels(): Partial<Record<RefusalFix, string>> {
  return {
    anyTable: t("reservation.refused.fix.anyTable"),
    party: t("reservation.refused.fix.party"),
    waitlist: t("reservation.refused.fix.waitlist"),
  };
}

/** Puts the focus on the party size control: the number field when it is open, else the size that is chosen. */
export function focusPartySize(container: HTMLElement | null) {
  const found = ["input", "[role=radio][aria-checked=true]", "[role=radio]"].map((selector) => container?.querySelector<HTMLElement>(selector));
  found.find(Boolean)?.focus();
}
