import type { WriteErrorCode, WriteResult } from "./reservation-types";

export class ReservationError extends Error {
  constructor(
    readonly code: WriteErrorCode,
    readonly details?: Record<string, unknown>,
  ) {
    super(code);
  }
}

export function isExclusionViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const e = error as { code?: string; constraint?: string; cause?: unknown };
  if (e.code === "23P01" || e.constraint === "table_allocations_no_overlap") {
    return true;
  }
  return isExclusionViolation(e.cause);
}

// A write that names its tables can still take a planned table between plan and insert. The database refuses it
// (23P01), so a planned write replans a bounded number of times before it reports the conflict.
const PLAN_ATTEMPTS = 3;

export async function replanOnConflict<T>(planned: boolean, run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (!planned || attempt >= PLAN_ATTEMPTS || !isExclusionViolation(error)) throw error;
    }
  }
}

/** The answer of a write that failed: `taken` when the database refused a table, the refusal's own code otherwise. */
export function writeFailure(error: unknown, taken: WriteErrorCode = "slot_taken"): Extract<WriteResult, { ok: false }> {
  if (isExclusionViolation(error)) return { ok: false, code: taken };
  if (error instanceof ReservationError) return { ok: false, code: error.code, details: error.details };
  throw error;
}
