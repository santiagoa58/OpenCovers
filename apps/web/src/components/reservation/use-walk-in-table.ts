import { useTables } from "@/hooks/use-tables";
import type { TableJoin } from "@/lib/api";

/**
 * The table a walk-in is for: the one tapped on the plan (with the others it is joined to) until the host gives it
 * up for any free table.
 */
export function useWalkInTable(
  venueId: string,
  tapped: { id?: string; name?: string; joined?: TableJoin },
  anyTable: boolean,
) {
  const tableId = anyTable ? undefined : tapped.id;
  const tableIds = tableId ? (tapped.joined?.tables ?? [tableId]) : [];
  const held = (useTables(tableId ? venueId : null).data?.tables ?? []).filter((item) => tableIds.includes(item.id));
  const joinedName = held.length > 1 ? held.map((item) => item.name).join(" + ") : tapped.name;
  return {
    tableIds,
    tableName: anyTable ? undefined : joinedName,
    seats: held.length > 0 ? (tapped.joined?.seats ?? held[0].seats) : null,
  };
}
