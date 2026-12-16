import { ApiError } from "@/lib/api";
import { isServerUnreachable } from "@/lib/server-status";
import { shiftIso, todayIso, venueMoment } from "@/lib/date";
import { shortDate } from "@/lib/layout-words";
import { formatClockTime } from "@/lib/time-format";
import { useUiStore } from "@/stores/ui-store";
import { currentLocale, t, type MessageKey } from "@/i18n";
import { CATALOG } from "@/i18n/catalog";

const apiKey = (code: string) => `errors.api.${code}` as MessageKey;
const authKey = (code: string) => `errors.auth.${code}` as MessageKey;
const has = (key: MessageKey) => Object.hasOwn(CATALOG.en, key);

/** The message for one of the API's documented error codes (docs/contract/errors.md), or null for a code this app does not know. */
export function apiErrorText(code: string): string | null {
  return has(apiKey(code)) ? t(apiKey(code)) : null;
}

/** A table that a floor layout does not offer at some time. `until` is ready to be shown: a time, a date or both. */
export interface UnavailableTable {
  id: string;
  name: string;
  reason: "closed" | "joined";
  /** The names of the tables it is one table with. */
  with?: string[];
  until: string | null;
  /** The last day of it, when that is not today. */
  untilDate?: string;
}

const list = (names: string[]) => new Intl.ListFormat(currentLocale(), { type: "conjunction" }).format(names);

/** Which message variant tells the end: with a time, a date, both or none. */
function endSuffix(until: string | null, untilDate: string | undefined): "Moment" | "Time" | "Date" | "" {
  if (until && untilDate) return "Moment";
  if (until) return "Time";
  return untilDate ? "Date" : "";
}

/** "T4 and T5 are closed until 23:30. T1 is joined with T2." Tables with the same reason and the same end share a sentence. */
export function unavailableText(tables: UnavailableTable[]): string {
  const groups = new Map<string, UnavailableTable[]>();
  for (const table of tables) {
    const key = JSON.stringify([table.reason, table.with, table.until, table.untilDate]);
    groups.set(key, [...(groups.get(key) ?? []), table]);
  }
  return [...groups.values()]
    .map((group) => {
      const [{ reason, with: others, until, untilDate }] = group;
      const end = endSuffix(until, untilDate);
      return t(`errors.table.${reason}${end}`, {
        count: group.length,
        tables: list(group.map((table) => table.name)),
        others: others?.length ? list(others) : t("errors.table.another"),
        time: until ?? "",
        date: untilDate ?? "",
      });
    })
    .join(" ");
}

/** When a layout ends, with its day when that is not today. One that ends at midnight is over with the day before. */
function endOf(iso: string): Pick<UnavailableTable, "until" | "untilDate"> {
  const { date, time } = venueMoment(iso);
  const midnight = time === "00:00";
  const last = midnight ? shiftIso(date, -1) : date;
  const until = formatClockTime(time, useUiStore.getState().timeFormat);
  if (last === todayIso()) return { until };
  return { until: midnight ? null : until, untilDate: shortDate(last) };
}

/** Which tables a write was refused for because of the floor layout, and why. Null for any other failure. */
export function tableUnavailableText(err: unknown): string | null {
  if (!isApiError(err, "table_unavailable")) return null;
  const tables = (err as ApiError).details?.tables as UnavailableTable[] | undefined;
  return tables?.length ? unavailableText(tables.map((table) => ({ ...table, ...(table.until ? endOf(table.until) : {}) }))) : null;
}

/**
 * What to do about a failure the API gave no words for: check the connection when the server did not answer at all,
 * otherwise try again. It follows the caller's "Could not ..." so the message never ends at "it did not work".
 */
export function errorRetryHint(err: unknown): string {
  return t(isServerUnreachable(err) ? "errors.hint.unreachable" : "errors.hint.retry");
}

/**
 * Turn any thrown value into text safe to show a staff user: what happened and what to do about it.
 * A documented code has its own words. Unknown codes and plain errors (network failures included) use the
 * caller's fallback, which says what could not be done, followed by what to try; raw codes and internals are
 * never shown. Pass `complete` when the fallback already says what to do.
 */
export function errorMessage(err: unknown, fallback: string, opts: { complete?: boolean } = {}): string {
  if (err instanceof ApiError) {
    if (err.status === 429) return t("errors.api.rate_limited");
    const unavailable = tableUnavailableText(err);
    if (unavailable) return `${unavailable} ${t("errors.table.pickAnother")}`;
    const known = apiErrorText(err.code);
    if (known) return known;
  }
  return opts.complete ? fallback : `${fallback} ${errorRetryHint(err)}`;
}

/** Same, for Better Auth `{ error }` results (`status`, UPPER_SNAKE `code`). */
export function authErrorMessage(
  error: { status?: number; code?: string; message?: string } | null | undefined,
  fallback: string,
): string {
  if (error?.status === 429) return t("errors.api.rate_limited");
  if (error?.status !== undefined && error.status >= 500) return t("errors.serverError");
  if (error?.code === "INVALID_INVITATION") return t("errors.api.invalid_invitation");
  if (error?.code && has(authKey(error.code))) return t(authKey(error.code));
  // What stands in front of the sign-in service answers in the API's own vocabulary (`invalid_request`), not its.
  if (error?.code && has(apiKey(error.code))) return t(apiKey(error.code));
  // The sign-in service words an unknown failure in English only, so other languages get the caller's own text.
  return (currentLocale() === "en" && error?.message) || fallback;
}

export function isApiError(err: unknown, code: string): boolean {
  return err instanceof ApiError && err.code === code;
}
