import { useMemo } from "react";
import { TablePicker } from "@/components/reservation/table-picker";
import { useTableAvailability } from "@/hooks/use-table-availability";
import type { Reservation, Table } from "@/lib/api";
import { clockOf, heldDuring, type PlanRow } from "@/lib/seating-draft";

/**
 * The app's table picker, where "taken" means taken in the plan while this party is there. A taken table can be chosen.
 * What the floor layout closes, joins or adds at the party's time is asked apart, because the plan's answer does not say.
 */
export function PlanTablePicker({
  venueId,
  row,
  rows,
  nearby,
  date,
  tables,
  turnTimes,
  labelledBy,
  onChange,
}: {
  venueId: string;
  row: PlanRow;
  rows: PlanRow[];
  nearby: Reservation[];
  date: string;
  tables: Table[];
  turnTimes: { upTo: number; minutes: number }[] | undefined;
  labelledBy: string;
  onChange: (tables: string[]) => void;
}) {
  const room = useTableAvailability(venueId, row.partySize > 0 ? { date, time: row.time, partySize: row.partySize } : null).data?.tables;
  const availability = useMemo(() => {
    const held = heldDuring(row, rows, nearby, date, turnTimes);
    const known = room ?? tables.filter((table) => !table.layoutOnly);
    return known.map(({ id, ...layout }) => {
      const until = held.get(id);
      return {
        id,
        ...("unavailable" in layout ? { unavailable: layout.unavailable } : {}),
        ...("joined" in layout ? { joined: layout.joined } : {}),
        available: until === undefined,
        ...(until === undefined ? {} : { reservedUntil: clockOf(until) }),
      };
    });
  }, [row, rows, nearby, date, tables, turnTimes, room]);
  return (
    <TablePicker
      tables={tables}
      selected={row.tables}
      partySize={row.partySize}
      availability={availability}
      keeps={row.seated ? (row.stored?.tables ?? []) : []}
      labelledBy={labelledBy}
      onChange={onChange}
    />
  );
}
