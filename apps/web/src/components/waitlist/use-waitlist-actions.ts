import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTables } from "@/hooks/use-tables";
import { t as say, useT } from "@/i18n";
import { api, type WaitlistEntry } from "@/lib/api";
import { defer } from "@/lib/deferred";
import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";
import { REMOVE_KIND, refresh, seatedMessage, unseat } from "./waitlist-actions";

/** Seating a waiting party and taking one off the list, both with an Undo. */
export function useWaitlistActions(venueId: string) {
  const t = useT();
  const queryClient = useQueryClient();
  const tables = useTables(venueId).data?.tables;
  const [seating, setSeating] = useState<string | null>(null);

  async function seat(entry: WaitlistEntry) {
    setSeating(entry.id);
    try {
      const reservation = await api.seatWaitlist(venueId, entry.id);
      queryClient.setQueryData<{ entries: WaitlistEntry[] }>(["waitlist", venueId], (current) =>
        current ? { ...current, entries: current.entries.filter((item) => item.id !== entry.id) } : current,
      );
      toast.success(seatedMessage(entry, reservation.tables ?? [], tables), {
        action: { label: t("common.undo"), onClick: () => void unseat(queryClient, venueId, entry) },
      });
    } catch (err) {
      toast.error(errorMessage(err, t("waitlist.seatFailed")));
    } finally {
      setSeating(null);
      refresh(queryClient, venueId);
    }
  }

  function remove(entry: WaitlistEntry) {
    const name = entry.guestName;
    defer({
      id: `waitlist:${entry.id}`,
      kind: REMOVE_KIND,
      target: entry.id,
      message: name ? say("waitlist.removedNamed", { name }) : say("waitlist.removed"),
      send: ({ keepalive }) => api.cancelWaitlist(venueId, entry.id, { keepalive }),
      onSent: (answer) => {
        queryClient.setQueryData(["waitlist", venueId], answer);
        refresh(queryClient, venueId);
      },
      onUndo: () => toast.info(name ? say("waitlist.keptNamed", { name }) : say("waitlist.kept")),
      onFailed: (err) => {
        toast.error(errorMessage(err, name ? say("waitlist.removeFailedNamed", { name }) : say("waitlist.removeFailed")));
        refresh(queryClient, venueId);
      },
    });
  }

  return { seating, seat, remove };
}
