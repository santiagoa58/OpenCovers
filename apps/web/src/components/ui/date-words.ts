import { currentLocale } from "@/i18n";
import { shiftIso, todayIso } from "@/lib/date";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** "Today · Tue, Dec 15", "Tomorrow · Wed, Dec 16" or "Fri, Nov 20" (with the year when it is not this one). */
export function readableDate(iso: string, words: { today: string; tomorrow: string; yesterday: string }): string {
  if (!ISO.test(iso)) return iso;
  const [year, month, day] = iso.split("-").map(Number);
  const today = todayIso();
  const short = new Intl.DateTimeFormat(currentLocale(), {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(year === Number(today.slice(0, 4)) ? {} : { year: "numeric" }),
  }).format(new Date(year, month - 1, day));
  const word = dayWord(iso, words);
  return word ? `${word} · ${short}` : short;
}

/** "Today", "Tomorrow" or "Yesterday" for a date that has such a word, else null. */
export function dayWord(iso: string, words: { today: string; tomorrow: string; yesterday: string }): string | null {
  if (!ISO.test(iso)) return null;
  const today = todayIso();
  if (iso === today) return words.today;
  if (iso === shiftIso(today, 1)) return words.tomorrow;
  if (iso === shiftIso(today, -1)) return words.yesterday;
  return null;
}
