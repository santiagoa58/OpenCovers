import type { Translate } from "@/i18n";

/** "1 h 45 min": how long a party keeps its table. */
export function stayText(minutes: number, t: Translate): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return t("dates.elapsed.minutes", { count: rest });
  return rest === 0 ? t("dates.elapsed.hours", { count: hours }) : t("dates.elapsed.hoursMinutes", { hours, minutes: rest });
}
