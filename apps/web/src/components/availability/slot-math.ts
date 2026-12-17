import type { AvailabilitySlot, PacingSlot } from "@/lib/api";

/** From this share of the pacing limit on, a free time is shown as nearly full. */
const NEARLY_FULL = 0.8;

export function isNearlyFull(load: PacingSlot | undefined): boolean {
  return Boolean(load && load.capacity > 0 && load.covers / load.capacity >= NEARLY_FULL);
}

/**
 * The times of a service that are already behind the venue's clock: the leading run of slots earlier than `now`.
 * A service that runs past midnight lists its small hours last, and those belong to the night ahead, so the run
 * stops at the first slot that is not earlier.
 */
export function pastSlotCount(slots: AvailabilitySlot[], now: string | null): number {
  if (!now) return 0;
  let count = 0;
  let previous = "";
  for (const slot of slots) {
    if (slot.time >= now || slot.time <= previous) break;
    previous = slot.time;
    count += 1;
  }
  return count;
}
