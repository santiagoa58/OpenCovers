/** The most tables the form of Settings adds in one go: it saves them one after the other. */
export const MAX_TABLES_AT_ONCE = 100;

const NUMBERED = /^(.*?)(\d+)$/;

/**
 * `count` names counting up from the one typed: "A1" gives A1, A2, A3. A name with no number at its end gets one:
 * "Window" gives "Window 1", "Window 2". A number written with leading zeros keeps its width ("A01", "A02").
 */
export function numberedNames(name: string, count: number): string[] {
  if (!(count > 1)) return [name];
  const typed = name.trim();
  const match = NUMBERED.exec(typed);
  const prefix = match?.[1] ?? `${typed} `;
  const digits = match?.[2] ?? "1";
  const width = digits.startsWith("0") ? digits.length : 0;
  return Array.from({ length: count }, (_, index) => `${prefix}${String(Number(digits) + index).padStart(width, "0")}`);
}

/** Whether `next` is the name after `name`: the same words, and the number one higher. */
function follows(name: string, next: string): boolean {
  const a = NUMBERED.exec(name);
  const b = NUMBERED.exec(next);
  return Boolean(a && b && a[1] === b[1] && Number(b[2]) === Number(a[2]) + 1);
}

/** "A1, A2, A3, A4, B1" as "A1–A4, B1": a run of three or more names that count up is said by its two ends. */
export function compactNames(names: string[]): string {
  const parts: string[] = [];
  for (let start = 0; start < names.length; ) {
    let end = start;
    while (end + 1 < names.length && follows(names[end] ?? "", names[end + 1] ?? "")) end++;
    parts.push(end - start >= 2 ? `${names[start]}–${names[end]}` : names.slice(start, end + 1).join(", "));
    start = end + 1;
  }
  return parts.join(", ");
}
