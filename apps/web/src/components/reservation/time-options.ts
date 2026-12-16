import type { TimeOptionGroup } from "@/components/time-field-options";
import type { Availability, AvailabilitySlot } from "@/lib/api";
import { byStartTime } from "@/lib/service-order";

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** The day's services, earliest first, each with its slots. */
export function servicesInOrder(availability: Availability | undefined): [string, AvailabilitySlot[]][] {
  return byStartTime(Object.entries(availability ?? {}), ([, slots]) => slots[0]?.time);
}

/** The bookable times of a day as one list for the time field, a full time marked with `fullNote`. */
export function timeOptions(availability: Availability | undefined, fullNote: string): TimeOptionGroup[] {
  return servicesInOrder(availability)
    .filter(([, slots]) => slots.length > 0)
    .map(([service, slots]) => ({
      label: service.charAt(0).toUpperCase() + service.slice(1),
      times: slots.map((slot) => ({ value: slot.time, note: slot.available ? undefined : fullNote })),
    }));
}

/** The slot of a time, if the day has one at that time. */
export function slotAt(availability: Availability | undefined, time: string): AvailabilitySlot | undefined {
  return Object.values(availability ?? {}).flat().find((slot) => slot.time === time);
}

/** The free time closest to `time`, the later one on a tie. */
export function nearestFree(availability: Availability | undefined, time: string): string | undefined {
  if (!/^\d{2}:\d{2}$/.test(time)) return undefined;
  const at = minutes(time);
  return Object.values(availability ?? {})
    .flat()
    .filter((slot) => slot.available && slot.time !== time)
    .sort((a, b) => Math.abs(minutes(a.time) - at) - Math.abs(minutes(b.time) - at) || minutes(b.time) - minutes(a.time))[0]?.time;
}

/** The first free slot at or after `time`: where a booking started "now" lands on the venue's grid. */
export function nextFreeFrom(availability: Availability | undefined, time: string): string | undefined {
  if (!/^\d{2}:\d{2}$/.test(time)) return undefined;
  return Object.values(availability ?? {})
    .flat()
    .filter((slot) => slot.available && slot.time >= time)
    .sort((a, b) => a.time.localeCompare(b.time))[0]?.time;
}
