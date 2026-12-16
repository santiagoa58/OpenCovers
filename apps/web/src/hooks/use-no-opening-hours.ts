import { useServices } from "@/hooks/use-services";

/**
 * True once the venue's opening hours (its services) are read and there are none: no time of any day can be
 * booked. False while they load, so a screen never says "no opening hours" about hours it has not read.
 */
export function useNoOpeningHours(venueId: string | null): boolean {
  const { data } = useServices(venueId);
  // Only a list that was read and is empty counts: an answer of another shape says nothing about the hours.
  return Array.isArray(data?.services) && data.services.length === 0;
}
