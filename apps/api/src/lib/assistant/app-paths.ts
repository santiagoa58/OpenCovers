/**
 * The routes the person reaches only on a screen of the app, never through the assistant's general tools (ADR-0027,
 * amendment of 2026-12-17). `*` stands for any one segment. Everything else under the restaurant is allowed: each
 * route still checks the caller's role itself.
 */
const SCREEN_ONLY: readonly string[][] = [
  // They make or show secrets: API keys, a webhook's signing secret, an invitation link, a new booking key and a
  // guest's own link to their reservation. A secret must not pass through the model's provider.
  ["keys"],
  ["webhooks"],
  ["invitations"],
  ["online-booking", "rotate-key"],
  ["reservations", "*", "self-service-link"],
  // Erasure removes a guest's data for good and works on their contact or guest id.
  ["erasure"],
  // The blocklist is kept by contact or guest id, which the model never holds (ADR-0027, out of scope from the start).
  ["blocklist"],
  // The assistant itself: a chat must not start chats or answer its own approvals.
  ["assistant"],
];

/** The answer of a path that is not one of the restaurant's own, or is one the person reaches only on its screen. */
export type PathRefusal = { ok: false; code: "invalid_path" | "only_on_screen" };

function screenOnly(segments: readonly string[]): boolean {
  const lower = segments.map((segment) => segment.toLowerCase());
  return SCREEN_ONLY.some((pattern) => pattern.length <= lower.length && pattern.every((part, index) => part === "*" || part === lower[index]));
}

/**
 * The segments of a path under the restaurant, or why it is refused. A path that could leave the restaurant (`..`, a
 * scheme, `//`, a query, an escaped character such as an encoded slash) is refused rather than cleaned up.
 */
export function pathSegments(path: string): { ok: true; segments: string[] } | PathRefusal {
  const controls = [...path].some((char) => char < " ");
  if (!path.startsWith("/") || controls || /\/\/|[\\?#%]/.test(path)) return { ok: false, code: "invalid_path" };
  const segments = path.slice(1).split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) return { ok: false, code: "invalid_path" };
  return { ok: true, segments };
}

/** The path to send, built again from its segments, or why it is refused. */
export function appPath(path: string): { ok: true; path: string } | PathRefusal {
  const parsed = pathSegments(path);
  if (!parsed.ok) return parsed;
  if (screenOnly(parsed.segments)) return { ok: false, code: "only_on_screen" };
  return { ok: true, path: `/${parsed.segments.map((segment) => encodeURIComponent(segment)).join("/")}` };
}

/** Whether a route of the contract, written with its `{placeholders}`, is one the person reaches only on its screen. */
export const isScreenOnly = (template: string): boolean => screenOnly(template.split("/").filter(Boolean));
