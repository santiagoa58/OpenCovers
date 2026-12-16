import type { Translate } from "./messages";

/** The party size as the guest reads it: "1 person" or "N people", in the page's language. */
export const partyLabel = (t: Translate, n: number): string =>
  n === 1 ? t("field.partyOptionOne") : t("field.partyOption", { n });
