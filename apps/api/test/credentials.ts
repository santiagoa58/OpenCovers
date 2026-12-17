/** Who sends a request: a signed-in person (their cookie), an API key, or nobody. */
export type Caller = { cookie: string } | { apikey: string } | null;

/** The headers that carry the caller's credentials. */
export function credentialsOf(who: Caller): Record<string, string> {
  if (who === null) return {};
  return "cookie" in who ? { Cookie: who.cookie } : { apikey: who.apikey };
}
