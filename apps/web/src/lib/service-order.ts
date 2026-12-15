/**
 * Services as the day runs: breakfast before lunch before dinner. The API lists them in the order they were
 * created, which is not the order a host reads a day in. `startOf` gives a service's first time, "HH:mm".
 */
export function byStartTime<T>(services: T[], startOf: (service: T) => string | undefined): T[] {
  return [...services].sort((a, b) => (startOf(a) ?? "99:99").localeCompare(startOf(b) ?? "99:99"));
}
