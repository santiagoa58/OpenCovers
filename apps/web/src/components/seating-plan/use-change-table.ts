import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { TableScope } from "@/components/table-scope-field";
import { useT } from "@/i18n";
import { api, type Table } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import type { DayTables } from "./use-day-tables";

/** Which table is being changed, and what is done to it: opened again for the day or for good, or given other seats. */
export function useChangeTable(venueId: string, tables: Table[], day: DayTables, done: () => void) {
  const t = useT();
  const queryClient = useQueryClient();
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [seats, setSeats] = useState<string | null>(null);
  const [scope, setScope] = useState<TableScope>("date");
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // The first table the layout closes comes first: that is what a party without a table is waiting for.
  const picked = tables.find((table) => table.id === pickedId) ?? tables.find((table) => day.closed.includes(table.id)) ?? tables[0];
  const closed = picked !== undefined && day.closed.includes(picked.id);
  const seatCount = Number(seats ?? picked?.seats ?? 0);
  const seatsOk = Number.isInteger(seatCount) && seatCount >= 1;

  function pick(id: string) {
    setPickedId(id);
    setSeats(null);
    setFailure(null);
  }

  async function reopen(table: Table) {
    // A table can be opened for good only where a kept layout closes it; otherwise the day is the only choice.
    if (scope === "keep" && day.layoutName !== null) return day.reopenInLayout(table.id, table.name);
    return day.reopenOnDate(table.id, table.name);
  }

  async function changeSeats(table: Table) {
    try {
      await api.upsertTable(venueId, { id: table.id, name: table.name, seats: seatCount, zone: table.zone, shape: table.shape });
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["tables", venueId] }), queryClient.invalidateQueries({ queryKey: ["availability", venueId] })]);
      return null;
    } catch (error) {
      return errorMessage(error, t("setup.table.saveFailed"));
    }
  }

  async function submit() {
    if (!picked || (!closed && !seatsOk)) return;
    setFailure(null);
    setSaving(true);
    const problem = await (closed ? reopen(picked) : changeSeats(picked));
    setSaving(false);
    if (problem === null) done();
    else setFailure(problem);
  }

  return { picked, closed, seats: seats ?? String(picked?.seats ?? ""), setSeats, seatsOk, scope, setScope, pick, failure, saving, submit };
}

export type ChangeTable = ReturnType<typeof useChangeTable>;
