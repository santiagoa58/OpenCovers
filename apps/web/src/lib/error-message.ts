import { ApiError } from "@/lib/api";
import { isServerUnreachable } from "@/lib/server-status";
import { currentLocale, t, type MessageKey } from "@/i18n";
import { CATALOG } from "@/i18n/catalog";

const apiKey = (code: string) => `errors.api.${code}` as MessageKey;
const authKey = (code: string) => `errors.auth.${code}` as MessageKey;
const has = (key: MessageKey) => Object.hasOwn(CATALOG.en, key);

/** The message for one of the API's documented error codes (docs/contract/errors.md), or null for a code this app does not know. */
export function apiErrorText(code: string): string | null {
  return has(apiKey(code)) ? t(apiKey(code)) : null;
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
