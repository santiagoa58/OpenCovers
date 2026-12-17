export const TIMEZONES = [
  "Europe/Madrid",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Rome",
  "Europe/Lisbon",
  "Europe/Amsterdam",
  "Europe/Brussels",
  "Europe/Dublin",
  "Europe/Stockholm",
  "Europe/Warsaw",
  "Europe/Zurich",
  "Europe/Athens",
  "Europe/Istanbul",
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Phoenix",
  "America/Mexico_City",
  "America/Bogota",
  "America/Lima",
  "America/Santiago",
  "America/Sao_Paulo",
  "America/Buenos_Aires",
  "Africa/Casablanca",
  "Africa/Cairo",
  "Africa/Johannesburg",
  "Asia/Dubai",
  "Asia/Doha",
  "Asia/Jerusalem",
  "Asia/Kolkata",
  "Asia/Bangkok",
  "Asia/Singapore",
  "Asia/Hong_Kong",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Australia/Perth",
  "Australia/Sydney",
  "Australia/Melbourne",
  "Pacific/Auckland",
] as const;

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** The name the browser itself uses for a zone, which may be an older one ("Asia/Calcutta" for "Asia/Kolkata"). */
function canonical(zone: string): string {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    return zone;
  }
}

/**
 * The zones to choose from and the one chosen at first: the zone of this device. A device that names a zone of the
 * list by another name gets the list's name, so the zone is listed once; a zone the list lacks is added at its end.
 */
export function timeZoneChoices(detected: string = browserTimeZone()): { options: string[]; detected: string } {
  const own = canonical(detected);
  const listed = TIMEZONES.find((zone) => zone === detected || canonical(zone) === own);
  return listed ? { options: [...TIMEZONES], detected: listed } : { options: [...TIMEZONES, detected], detected };
}
