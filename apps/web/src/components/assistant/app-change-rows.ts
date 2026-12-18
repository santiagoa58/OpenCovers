import type { Translate } from "@/i18n";

/** One value a change made through the app's general tool sends, under the name the app gives it. */
export interface SentRow {
  label: string;
  value: string;
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isScalar = (value: unknown) => value === null || typeof value !== "object";

/** A single value in words: data stays as it is, and only the app's own words are translated. */
// TODO(assistant): ids in values (tables: ["..."], tableId) come out as the raw id, see partWords. Show the table's
// name.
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
    const label = prefix ? `${prefix} › ${nameWords(name).toLowerCase()}` : nameWords(name);
    if (isPlainObject(value)) return sentRows(value, t, label);
    if (Array.isArray(value) && !value.every(isScalar)) {
      return value.flatMap((item, index) => (isPlainObject(item) ? sentRows(item, t, `${label} ${index + 1}`) : [{ label: `${label} ${index + 1}`, value: valueWords(item, t) }]));
    }
    return [{ label, value: valueWords(value, t) }];
  });
}

/** One request of a change made through the app's general tool. */
export interface AppRequest {
  /** Where it comes in the change: the first, the second. */
  place: number;
  method: string;
  path: string;
  body?: unknown;
}

/** The requests of a change, as the assistant sent them. A conversation kept from before holds one, written without a list. */
export function appRequests(input: Record<string, unknown>): AppRequest[] {
  const list = Array.isArray(input.requests) ? input.requests : [input];
  return list.filter(isPlainObject).map((one, index) => ({ place: index + 1, method: String(one.method ?? ""), path: String(one.path ?? ""), body: one.body }));
}

/** A name as the app's reference writes it (`maxPartySize`, `online-booking`), as words a person reads. */
export function nameWords(name: string): string {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A part of a path: a name of the app in words, and the id of one thing (it holds a digit) as it is. */
// TODO(assistant): a part with a digit is shown as it is, so "Change in the app" reads "Tables › 3f9a..." with the
// table's internal id, and a body value that is a table id is shown raw by valueWords. The person approving cannot
// tell which table. Look ids up in the tables and reservations the app holds and show the name; an id with no digit
// is also run through nameWords, which mangles it.
const partWords = (part: string): string => (/\d/.test(part) ? part : nameWords(part));

/** What a change acts on, from its path: each part of it, in order. */
export const targetWords = (path: unknown): string =>
  typeof path === "string" ? path.split("/").filter(Boolean).map(partWords).join(" › ") : "";
