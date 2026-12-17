import { t } from "@/i18n";
import { ApiError } from "@/lib/api";
import { apiErrorText, tableUnavailableText } from "@/lib/error-message";

/** What the person can do about a booking that was not made; each one is a button of the form's alert. */
export type RefusalFix = "table" | "auto" | "pickTables" | "time" | "date" | "party" | "anyTable" | "waitlist" | "join";

/** Why a booking or a walk-in was not made, in the words of the form: a short title, the reason and the ways out. */
export interface Refusal {
  title: string;
  reason: string;
  fixes: RefusalFix[];
  /** Free tables the engine says could be joined for this party: tapping `join` books exactly these. */
  /** Left out it is an error; a refusal with a way forward that costs nothing is a warning. */
  tone?: "warning";
  join?: { tableIds: string[]; label: string };
}

/** The engine's refusals that are about when or for how many, each with its title and the field that fixes it. */
const KNOWN: Record<string, { title: () => string; fix: RefusalFix }> = {
  outside_hours: { title: () => t("reservation.refused.outsideHours"), fix: "time" },
  lead_time_violation: { title: () => t("reservation.refused.tooSoon"), fix: "time" },
  date_blocked: { title: () => t("reservation.refused.dateBlocked"), fix: "date" },
  beyond_booking_horizon: { title: () => t("reservation.refused.tooFarAhead"), fix: "date" },
  party_size_too_large: { title: () => t("reservation.refused.partyTooLarge"), fix: "party" },
  party_size_too_small: { title: () => t("reservation.refused.partyTooSmall"), fix: "party" },
};

/**
 * A thrown value as a refusal the form can show. A documented code gets its own title and the field to change; any
 * other documented code keeps the engine's sentence under `title`; anything else (the network, an unknown code)
 * says that nothing was saved, so nobody wonders whether the booking went through.
 */
export function refusalOf(err: unknown, title: string): Refusal {
  const unavailable = tableUnavailableText(err);
  if (unavailable) return { title: t("reservation.refused.tableUnavailable"), reason: unavailable, fixes: ["table", "auto"] };
  if (err instanceof ApiError && err.status !== 429) {
    const known = KNOWN[err.code];
    const text = apiErrorText(err.code);
    if (known && text) return { title: known.title(), reason: text, fixes: [known.fix] };
    if (text) return { title, reason: text, fixes: [] };
  }
  if (err instanceof ApiError && err.status === 429) return { title, reason: t("errors.api.rate_limited"), fixes: [] };
  return { title, reason: t("reservation.refused.nothingSaved"), fixes: [] };
}

/** Why the party size cannot be used, or null when it can. */
export function partySizeError(partySize: number): string | null {
  if (!Number.isFinite(partySize)) return t("reservation.partySizeRequired");
  return partySize < 1 ? t("reservation.atLeastOne") : null;
}
