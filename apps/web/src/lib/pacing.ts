import type { PacingSlot } from "@/lib/api";

export type PacingLevel = "empty" | "low" | "medium" | "high";

/** Share of capacity from which a slot counts as medium or high. */
export const MEDIUM_FROM = 0.5;
export const HIGH_FROM = 0.8;

export function pacingRatio(slot: PacingSlot): number {
  return slot.capacity > 0 ? slot.covers / slot.capacity : 0;
}

export function pacingLevel(slot: PacingSlot): PacingLevel {
  if (slot.covers === 0) return "empty";
  const ratio = pacingRatio(slot);
  if (ratio >= HIGH_FROM) return "high";
  if (ratio >= MEDIUM_FROM) return "medium";
  return "low";
}

/** The slot with the highest share of its capacity booked, or null when nothing is booked. */
export function peakSlot(slots: PacingSlot[]): PacingSlot | null {
  let peak: PacingSlot | null = null;
  for (const slot of slots) {
    if (slot.covers === 0) continue;
    if (!peak || pacingRatio(slot) > pacingRatio(peak)) peak = slot;
  }
  return peak;
}

/** How long a slot lasts: up to the next one, else since the one before, else a quarter of an hour. */
function slotInterval(start: number, next: number | null, previous: number | null): number {
  if (next !== null && next > start) return next - start;
  if (previous !== null && start > previous) return start - previous;
  return 15;
}

/** The real service-slot window covering a selected instant, even off quarter-hours. */
export function pacingSlotAtTime(
  time: string,
  slots: PacingSlot[],
): { slot: PacingSlot; start: number; end: number } | null {
  const toMinutes = (value: string) => {
    const [hour, minute] = value.split(":").map(Number);
    return hour * 60 + minute;
  };
  const selected = toMinutes(time);
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const start = toMinutes(slot.time);
    const next = slots[i + 1] ? toMinutes(slots[i + 1].time) : null;
    const previous = i > 0 ? toMinutes(slots[i - 1].time) : null;
    const interval = slotInterval(start, next, previous);
    if (selected >= start && selected < start + interval) {
      return { slot, start, end: start + interval };
    }
  }
  return null;
}
