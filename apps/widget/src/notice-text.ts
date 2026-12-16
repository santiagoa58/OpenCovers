import type { Explanation } from "./errors";
import type { Translate } from "./messages";

/** The words for an explanation, with the venue's phone number when the answer says to call and there is one. */
export const noticeText = (t: Translate, phone: string | null, explanation: Explanation): string =>
  explanation.phone && phone ? t("error.genericPhone", { phone }) : t(explanation.message);
