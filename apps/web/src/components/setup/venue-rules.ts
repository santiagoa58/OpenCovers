import type { Translate } from "@/i18n";
import { errorMessage, isApiError } from "@/lib/error-message";
import type { VenueConfig } from "@/lib/api";

export const OVERBOOKING_MAX = 1000;

/** What the card shows, as typed: every field is text until Save checks it. */
export interface RulesForm {
  slotIntervalMinutes: string;
  leadTimeMinutes: string;
  lastSeatingOffsetMinutes: string;
  overbookingCeiling: string;
  seatingMinutes: string;
}

export const DEFAULT_RULES_FORM: RulesForm = {
  slotIntervalMinutes: "15",
  leadTimeMinutes: "0",
  lastSeatingOffsetMinutes: "0",
  overbookingCeiling: "0",
  seatingMinutes: "120",
};

/** The part of the venue's settings this card edits. The rest (email, outside bookings, closed dates) has its own card. */
export function rulesOf(config: VenueConfig): RulesForm {
  return {
    slotIntervalMinutes: String(config.slotIntervalMinutes),
    leadTimeMinutes: String(config.leadTimeMinutes),
    lastSeatingOffsetMinutes: String(config.lastSeatingOffsetMinutes),
    overbookingCeiling: String(config.overbookingCeiling ?? 0),
    seatingMinutes: String(config.turnTimes?.[0]?.minutes ?? 120),
  };
}

function parseCeiling(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const n = Number(value);
  return n <= OVERBOOKING_MAX ? n : null;
}

function isSeatingDuration(text: string): boolean {
  const minutes = Number(text);
  return /^\d+$/.test(text.trim()) && Number.isInteger(minutes) && minutes >= 15 && minutes <= 480;
}

/** The settings to send for what was typed, or an Error naming the field that is not valid. */
export function rulesToConfig(form: RulesForm) {
  const ceiling = parseCeiling(form.overbookingCeiling);
  if (ceiling === null) throw new Error("overbooking_ceiling_invalid");
  if (!isSeatingDuration(form.seatingMinutes)) throw new Error("seating_duration_invalid");
  // Only the fields of this card are sent: the server keeps the rest of the venue's settings as they are.
  return {
    slotIntervalMinutes: Number(form.slotIntervalMinutes) || 0,
    leadTimeMinutes: Number(form.leadTimeMinutes) || 0,
    lastSeatingOffsetMinutes: Number(form.lastSeatingOffsetMinutes) || 0,
    overbookingCeiling: ceiling,
    // A single rule applies consistently to all party sizes. Existing bookings retain their stored end times.
    turnTimes: [{ upTo: 1000, minutes: Number(form.seatingMinutes) }],
  };
}

/** What the toast says when saving failed. */
export function saveFailureText(err: unknown, t: Translate): string {
  if (err instanceof Error && err.message === "overbooking_ceiling_invalid") return t("setup.venue.ceilingInvalid", { max: OVERBOOKING_MAX });
  if (err instanceof Error && err.message === "seating_duration_invalid") return t("setup.venue.durationInvalid");
  if (isApiError(err, "forbidden")) return t("setup.venue.forbidden");
  return errorMessage(err, t("setup.venue.saveFailed"));
}
