import { useTables } from "@/hooks/use-tables";

/**
 * The zone names the venue's tables carry, without the extra ones of a floor layout. A saved name no table has is
 * still listed by the form, so it can be removed. `ready` is false until the tables have loaded.
 */
export function useTableZones(venueId: string): { zones: string[]; ready: boolean } {
  const { data } = useTables(venueId);
  const zones = [...new Set((data?.tables ?? []).filter((tb) => !tb.layoutOnly).map((tb) => tb.zone.trim()).filter((z) => z !== ""))];
  return { zones, ready: data !== undefined };
}
