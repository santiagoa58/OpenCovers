import { useMemo } from "react";
import { TablePicker } from "@/components/reservation/table-picker";
import type { Reservation, Table } from "@/lib/api";
import { clockOf, heldDuring, type PlanRow } from "@/lib/seating-draft";

/** The app's table picker, where "taken" means taken in the plan while this party is there. A taken table can be chosen. */
export function PlanTablePicker({
  row,
  rows,
  nearby,
  date,
  tables,
  turnTimes,
  labelledBy,
  onChange,
}: {
  row: PlanRow;
  rows: PlanRow[];
  nearby: Reservation[];
  date: string;
  tables: Table[];
  turnTimes: { upTo: number; minutes: number }[] | undefined;
  labelledBy: string;
  onChange: (tables: string[]) => void;
}) {
  const availability = useMemo(() => {
    const held = heldDuring(row, rows, nearby, date, turnTimes);
    return tables.map(({ id }) => {
      const until = held.get(id);
      return {
        id,
        available: until === undefined,
        ...(until === undefined ? {} : { reservedUntil: clockOf(until) }),
      };
    });
  }, [row, rows, nearby, date, tables, turnTimes]);
  return (
    <TablePicker
      tables={tables}
      selected={row.tables}
      partySize={row.partySize}
      availability={availability}
      labelledBy={labelledBy}
      onChange={onChange}
    />
  );
}
