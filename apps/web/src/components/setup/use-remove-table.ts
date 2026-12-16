import { useState } from "react";
import { useMutation, type QueryClient } from "@tanstack/react-query";
import { useT } from "@/i18n";
import { api, type Table } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";
import { tableInUse, type TableInUse } from "./table-in-use";

/** Removing a table, with an Undo in the notice that follows, and the refusal when reservations still hold the table. */
export function useRemoveTable(venueId: string, queryClient: QueryClient) {
  const t = useT();
  const [removing, setRemoving] = useState<Table | null>(null);
  const [inUse, setInUse] = useState<TableInUse | null>(null);

  const refreshTables = () => {
    for (const key of ["tables", "availability", "floor", "table-availability", "layouts"]) {
      void queryClient.invalidateQueries({ queryKey: [key, venueId] });
    }
  };

  // A table keeps its id, so the one put back is the same table: its name, seats, area, shape and place on the plan.
  const restore = async (table: Table) => {
    try {
      await api.upsertTable(venueId, { id: table.id, name: table.name, seats: table.seats, zone: table.zone, shape: table.shape });
      await api.updateTableLayout(venueId, table.id, { x: table.posX, y: table.posY, rotation: table.rotation });
      toast.success(t("undo.tableRestored", { name: table.name }));
    } catch (err) {
      toast.error(errorMessage(err, t("undo.failed")));
    } finally {
      refreshTables();
    }
  };

  const remove = useMutation({
    mutationFn: (table: Table) => api.deleteTable(venueId, table.id),
    onSuccess: (_answer, table) => {
      refreshTables();
      setRemoving(null);
      toast.success(t("undo.tableDeleted", { name: table.name }), {
        action: { label: t("common.undo"), onClick: () => void restore(table) },
      });
    },
    onError: (err) => {
      // Reservations still hold the table: the dialog stays open and says which, so staff know what to move.
      const held = tableInUse(err);
      if (held) return setInUse(held);
      setRemoving(null);
      toast.error(errorMessage(err, t("setup.removeFailed")));
    },
  });

  return { removing, setRemoving, inUse, setInUse, remove };
}
