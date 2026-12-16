import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useTables } from "@/hooks/use-tables";
import { api, type Reservation } from "@/lib/api";
import { seatsOf, tableChoices, unavailableChosen } from "@/lib/table-choices";

/** The tables chosen for a reservation, what holds the others, and whether the choice can be saved. */
export function useAssignTables(venueId: string, reservation: Reservation | null, onDone: () => void) {
  const actions = useReservationActions(venueId);
  const tables = useTables(venueId).data?.tables ?? [];
  const [selected, setSelected] = useState<string[]>([]);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    setSelected(reservation?.tables ?? []);
    setFailure(null);
  }, [reservation]);

  // Who holds each table during this party's visit, so a table that is taken says so before it is chosen.
  const availability = useQuery({
    queryKey: ["table-availability", venueId, reservation?.date, reservation?.time, reservation?.partySize],
    queryFn: () => api.getTableAvailability(venueId, reservation?.date ?? "", reservation?.time ?? "", reservation?.partySize ?? 1),
    enabled: reservation !== null,
  });

  const partySize = reservation?.partySize ?? 0;
  const own = reservation?.tables ?? [];
  const keeps = reservation?.status === "seated" ? own : [];
  const choices = tableChoices(tables, availability.data?.tables, selected, keeps);
  const blocked = unavailableChosen(choices, selected, keeps).length > 0;
  const tooSmall = selected.length > 0 && partySize > seatsOf(choices, selected);
  const ready = selected.length > 0 && !tooSmall && !blocked;

  async function save() {
    if (!reservation || !ready) return;
    setFailure(null);
    if (await actions.setTables(reservation, selected, { onError: setFailure })) onDone();
  }

  return {
    tables,
    selected,
    choose: (next: string[]) => {
      setSelected(next);
      setFailure(null);
    },
    failure,
    availability: availability.data?.tables,
    partySize,
    own,
    keeps,
    ready,
    pending: actions.pending,
    save,
  };
}
