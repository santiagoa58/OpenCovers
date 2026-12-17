import { todayIso } from "@/lib/date";
import { readUrlParam, validDate } from "@/lib/url-state";
import { useAssistantStore } from "@/stores/assistant-store";
import { NO_ENTRY, planKey, useSeatingStore } from "@/stores/seating-store";

/** What the person has in front of them, sent with each message so "this party" or "these" mean what they see. */
export interface ScreenNow {
  view?: string;
  date?: string;
  time?: string;
  plan?: { date: string; unsavedChanges: number };
  reservationId?: string;
}

const VIEWS = ["floor", "agenda", "plan", "availability", "waitlist", "setup", "team"];
/** The screens that show one day. */
const OF_A_DAY = ["floor", "agenda", "availability"];

/** The screen as the address names it: the settings when a section of them is open, the floor plan when nothing is said. */
function viewNow(): string {
  const asked = readUrlParam("view");
  if (asked && VIEWS.includes(asked)) return asked;
  return readUrlParam("section") ? "setup" : "floor";
}

export function screenNow(venueId: string): ScreenNow {
  const view = viewNow();
  const date = readUrlParam("date");
  const time = readUrlParam("time");
  const plan = readUrlParam("plan");
  const entry = validDate(plan) ? (useSeatingStore.getState().entries[planKey(venueId, plan)] ?? NO_ENTRY) : null;
  const reservationId = useAssistantStore.getState().openReservation;
  return {
    view,
    ...(OF_A_DAY.includes(view) ? { date: validDate(date) ? date : todayIso() } : {}),
    ...(view === "floor" && time && /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? { time } : {}),
    ...(entry && validDate(plan) ? { plan: { date: plan, unsavedChanges: Object.keys(entry.plan.edits).length + entry.plan.added.length } } : {}),
    ...(reservationId ? { reservationId } : {}),
  };
}
