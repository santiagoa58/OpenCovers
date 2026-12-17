import type { Translate } from "@/i18n";

/** A save that stopped: how many things were saved, how many are left, and why it stopped. */
export interface SaveFailure {
  saved: number;
  left: number;
  reason: string;
}

/** What the bar under the plan says: what failed, or how many changes are not saved. */
export function arrangeStatus(t: Translate, arranging: boolean, failure: SaveFailure | null, count: number): string {
  if (!arranging) return "";
  if (failure) {
    const saved = failure.saved > 0 ? t("floor.arrange.failedSome", { count: failure.saved }) : t("floor.arrange.failedNone");
    return `${saved} ${t("floor.arrange.failedLeft", { count: failure.left })} ${failure.reason}`;
  }
  return count > 0 ? t("floor.arrange.pending", { count }) : t("floor.arrange.nothingYet");
}
