export function guestInitials(name?: string): string {
  if (!name) return "?";
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join("");
}

/**
 * The letters that stand for a person: the first letter of their first name and of their last, or of the one name
 * they gave. Without a name, the first letter of their email.
 */
export function personInitials(name: string | null | undefined, email?: string | null): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  const first = words.at(0);
  const last = words.length > 1 ? words.at(-1) : undefined;
  const letters = [first, last].map((word) => (word ? Array.from(word)[0] : "")).join("");
  if (letters) return letters.toLocaleUpperCase();
  const fromEmail = Array.from((email ?? "").trim())[0];
  return fromEmail ? fromEmail.toLocaleUpperCase() : "?";
}
