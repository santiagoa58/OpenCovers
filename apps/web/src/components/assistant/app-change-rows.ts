import type { Translate } from "@/i18n";

/** One value a change made through the app's general tool sends, under the name the app gives it. */
export interface SentRow {
  label: string;
  value: string;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isScalar = (value: unknown) => value === null || typeof value !== "object";

/** A single value in words: data stays as it is, and only the app's own words are translated. */
function valueWords(value: unknown, t: Translate): string {
  if (value === null || value === "") return t("assistant.value.empty");
  if (typeof value === "boolean") return t(value ? "assistant.value.yes" : "assistant.value.no");
  if (Array.isArray(value)) return value.length ? value.map((item) => valueWords(item, t)).join(", ") : t("assistant.value.empty");
  return String(value);
}

/**
 * Every value of the body, one row each, so the person approves what is really sent and not only the assistant's
 * sentence. A value inside another is named by both ("theme › font"); an item of a list by its place ("tables 2").
 */
export function sentRows(body: unknown, t: Translate, prefix = ""): SentRow[] {
  if (!isPlainObject(body)) return [];
  return Object.entries(body).flatMap(([name, value]) => {
    const label = prefix ? `${prefix} › ${name}` : name;
    if (isPlainObject(value)) return sentRows(value, t, label);
    if (Array.isArray(value) && !value.every(isScalar)) {
      return value.flatMap((item, index) => (isPlainObject(item) ? sentRows(item, t, `${label} ${index + 1}`) : [{ label: `${label} ${index + 1}`, value: valueWords(item, t) }]));
    }
    return [{ label, value: valueWords(value, t) }];
  });
}

/** What a change acts on, from its path: each part of it, in order. */
export const targetWords = (path: unknown): string =>
  typeof path === "string" ? path.split("/").filter(Boolean).join(" › ") : "";
