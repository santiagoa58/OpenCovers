import type { PillTone } from "@/components/pill";
import { t } from "@/i18n";
import type { WaitlistEntry } from "@/lib/api";

/** A wait gets a colour at these marks, in minutes: amber means "seat them soon", red means "they have waited long". */
const WAIT_SOON_MINUTES = 15;
const WAIT_LONG_MINUTES = 30;

export type WaitTone = "ok" | "soon" | "long";

export function waitTone(createdAt: string, now: number = Date.now()): WaitTone {
  const minutes = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 60000));
  if (minutes >= WAIT_LONG_MINUTES) return "long";
  return minutes >= WAIT_SOON_MINUTES ? "soon" : "ok";
}

export const WAIT_PILL: Record<WaitTone, PillTone> = { ok: "muted", soon: "warning", long: "danger" };

/** The colour of the wait runs down the edge of the row, so the eye finds the long waits without reading. */
export const WAIT_EDGE: Record<WaitTone, string> = {
  ok: "before:bg-transparent",
  soon: "before:bg-warning",
  long: "before:bg-destructive",
};

/** A wait in words with its unit: "under 1 min", "42 min", "1 h 5 min". Never a bare number. */
export function waitText(createdAt: string, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 60000));
  if (minutes < 1) return t("waitlist.wait.under");
  if (minutes < 60) return t("waitlist.wait.minutes", { minutes });
  return minutes % 60 === 0
    ? t("waitlist.wait.hours", { hours: Math.floor(minutes / 60) })
    : t("waitlist.wait.hoursMinutes", { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}

/** The hours the party can be seated in, as far as they gave them. */
export function windowText(entry: WaitlistEntry, displayTime: (time: string) => string): string | null {
  if (!entry.windowStart) return null;
  if (!entry.windowEnd) return t("waitlist.windowFrom", { from: displayTime(entry.windowStart) });
  return t("waitlist.window", { from: displayTime(entry.windowStart), to: displayTime(entry.windowEnd) });
}
