/**
 * The most characters of JSON one answer of a general tool passes to the model. A model reads about four characters
 * to a token, so this is about 10,000 tokens: several answers in one turn still leave the smallest model of the
 * catalog most of its context.
 */
export const MAX_ANSWER_CHARS = 40_000;

const size = (value: unknown) => JSON.stringify(value)?.length ?? 0;

/** The items of a list, from the first, that fit in `room` characters. */
function itemsThatFit(items: unknown[], room: number): unknown[] {
  const kept: unknown[] = [];
  let used = 2;
  for (const item of items) {
    used += size(item) + 1;
    if (used > room) break;
    kept.push(item);
  }
  return kept;
}

/** The longest list of the answer: the answer itself, or one of its fields. */
function longestList(value: unknown): { field?: string; items: unknown[] } | null {
  if (Array.isArray(value)) return { items: value };
  if (typeof value !== "object" || value === null) return null;
  const lists = Object.entries(value).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]));
  const [field, items] = lists.sort((a, b) => size(b[1]) - size(a[1]))[0] ?? [];
  return field === undefined || items === undefined ? null : { field, items };
}

const NARROW = "The answer was too long and was cut. Ask for less with the route's own query parameters (describeApp lists them), or ask for the next page.";

/**
 * The answer as it is when it fits. When it does not, its longest list keeps the items that fit and the answer says
 * how many it had; an answer with no list is cut as text. Either way it says how to ask for less.
 */
export function fitted(value: unknown): { data: unknown } | { data: unknown; cut: string; shown?: number; of?: number; list?: string } {
  const whole = size(value);
  if (whole <= MAX_ANSWER_CHARS) return { data: value };
  const list = longestList(value);
  if (list) {
    const rest = whole - size(list.items);
    const kept = itemsThatFit(list.items, MAX_ANSWER_CHARS - rest);
    const data = list.field === undefined ? kept : { ...(value as object), [list.field]: kept };
    if (size(data) <= MAX_ANSWER_CHARS) return { data, cut: NARROW, list: list.field, shown: kept.length, of: list.items.length };
  }
  return { data: JSON.stringify(value).slice(0, MAX_ANSWER_CHARS), cut: NARROW };
}
