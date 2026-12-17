/** The value, or a plain error naming what was missing. For tests that look something up and then use it. */
export function must<T>(value: T | null | undefined, what = "value"): T {
  if (value === null || value === undefined) throw new Error(`Expected ${what} to exist, but it is ${value}`);
  return value;
}
