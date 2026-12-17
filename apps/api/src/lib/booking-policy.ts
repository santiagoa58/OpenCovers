import { isCalendarDate } from "./time";

export interface DateRange {
  from: string;
  to: string;
}

export const MAX_ADVANCE_DAYS_MAX = 1000;
export const MAX_ACTIVE_PER_GUEST_MAX = 100;
export const BLOCKED_DATES_MAX = 366;

export function isMaxAdvanceDays(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_ADVANCE_DAYS_MAX;
}

export function isMaxActivePerGuest(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_ACTIVE_PER_GUEST_MAX;
}

function nextDay(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
}

/** One entry as a range: a date is a range of one day. Null when the entry is neither. */
function entryRange(entry: unknown): DateRange | null {
  if (isCalendarDate(entry)) return { from: entry, to: entry };
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
  if (Object.keys(entry).some((k) => k !== "from" && k !== "to")) return null;
  const { from, to } = entry as Record<string, unknown>;
  if (!isCalendarDate(from) || !isCalendarDate(to) || from > to) return null;
  return { from, to };
}

/** Sorted ranges with the overlapping and adjacent ones merged. */
function mergeRanges(ranges: DateRange[]): DateRange[] {
  const merged: DateRange[] = [];
  for (const range of [...ranges].sort((a, b) => a.from.localeCompare(b.from))) {
    const last = merged[merged.length - 1];
    if (last && range.from <= nextDay(last.to)) {
      if (range.to > last.to) last.to = range.to;
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

// Entries are "YYYY-MM-DD" or { from, to }. The result is sorted, with
// overlapping and adjacent ranges merged, so equal sets store equally.
export function parseBlockedDates(value: unknown): DateRange[] | null {
  if (!Array.isArray(value) || value.length > BLOCKED_DATES_MAX) return null;
  const ranges: DateRange[] = [];
  for (const entry of value) {
    const range = entryRange(entry);
    if (!range) return null;
    ranges.push(range);
  }
  return mergeRanges(ranges);
}

export function blockedRange(ranges: DateRange[], date: string): DateRange | undefined {
  return ranges.find((r) => r.from <= date && date <= r.to);
}
