import { useCallback, useState } from "react";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import { toast } from "@/lib/toast";

/**
 * Deleting cancelled and no-show reservations for good, after the person confirmed it. One request each, sent together
 * (ADR-0037), and one notice for what was deleted and one for what was not.
 */
export function useDeleteReservations(venueId: string, invalidate: () => void) {
  const [deleting, setDeleting] = useState(false);
  const remove = useCallback(
    async (rows: { id: string }[]): Promise<void> => {
      setDeleting(true);
      try {
        const results = await Promise.allSettled(rows.map((row) => api.deleteReservation(venueId, row.id)));
        const deleted = results.filter((result) => result.status === "fulfilled").length;
        const failed = results.length - deleted;
        if (deleted > 0) toast.success(t("agenda.delete.done", { count: deleted }));
        if (failed > 0) toast.error(t("agenda.delete.failed", { count: failed }));
      } finally {
        setDeleting(false);
        invalidate();
      }
    },
    [venueId, invalidate],
  );
  return { remove, deleting };
}
