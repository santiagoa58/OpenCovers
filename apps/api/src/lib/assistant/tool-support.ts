/** The answer of a tool whose call the API refused. */
export const fail = (code: string) => ({ ok: false as const, code });
/** One path segment of a request, whatever characters its value holds. */
export const segment = (value: string) => encodeURIComponent(value);
