/** One answer of the venue's own HTTP API: its JSON body, or the error code it refused with. */
export type VenueAnswer = { ok: true; data: unknown } | { ok: false; code: string; details?: unknown };

/**
 * The venue's HTTP API as the signed-in caller sees it. Every path is relative to `/v1/venues/{venueId}`, and the
 * venue id is fixed by the route that builds this, so no tool input can name another venue (ADR-0027).
 */
export interface VenueApi {
  get(path: string, query?: Record<string, string | number | undefined>): Promise<VenueAnswer>;
  /** A write. `toolCallId` becomes the `Idempotency-Key`, so approving the same call twice applies it once. */
  post(path: string, toolCallId: string, body?: unknown): Promise<VenueAnswer>;
  put(path: string, toolCallId: string, body: unknown): Promise<VenueAnswer>;
  patch(path: string, toolCallId: string, body: unknown): Promise<VenueAnswer>;
  delete(path: string, toolCallId: string, body?: unknown): Promise<VenueAnswer>;
}
