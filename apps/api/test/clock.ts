import { eq, sql } from "drizzle-orm";
import { vi } from "vitest";
import { db } from "../src/db/client";
import { reservations } from "../src/db/schema";

/**
 * Runs `run` with the clock at `instant`, then puts it back: for a step that waits for its time, such as seating the
 * party of a later day or marking it a no-show. A test that already set the clock gets its own time back.
 */
export async function at<T>(instant: string, run: () => T | Promise<T>): Promise<T> {
  const faked = vi.isFakeTimers();
  const before = Date.now();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(instant));
  try {
    return await run();
  } finally {
    if (faked) vi.setSystemTime(before);
    else vi.useRealTimers();
  }
}

/**
 * A party of a later day seated, as staff will seat it on its day: for a test about that day that needs one seated.
 * The engine seats a party only from its own day on, and a signed-in member cannot travel in time with the clock.
 */
export async function seatedAhead(id: string): Promise<void> {
  await db.update(reservations).set({ status: "seated", version: sql`${reservations.version} + 1` }).where(eq(reservations.id, id));
}
