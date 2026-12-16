import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useTables } from "@/hooks/use-tables";
import { api, type Reservation } from "@/lib/api";
import { seatsOf, tableChoices, unavailableChosen } from "@/lib/table-choices";

const sameTables = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));

/** The tables picked in the panel against the ones saved, and whether the pick can be saved or seated at. */
export function useChosenTables(venueId: string, r: Reservation, readOnly: boolean) {
  const tables = useTables(venueId).data?.tables ?? [];
  const saved = r.tables ?? [];
  const [selected, setSelected] = useState<string[]>(saved);
  const active = r.status === "booked" || r.status === "seated";
  // Follow the saved tables when they change on the server. They are compared by their ids, since a list is a new
  // array on every fetch; the pick is set again while rendering, so it never shows the tables of before.
  const savedKey = saved.join("|");
  const [followedKey, setFollowedKey] = useState(savedKey);
  if (followedKey !== savedKey) {
    setFollowedKey(savedKey);
    setSelected(saved);
  }

  const availability = useQuery({
    queryKey: ["table-availability", venueId, r.date, r.time, r.partySize],
    queryFn: () => api.getTableAvailability(venueId, r.date, r.time, r.partySize),
    enabled: active && !readOnly,
  });

  const dirty = !sameTables(selected, saved);
  const keeps = r.status === "seated" ? saved : [];
  const choices = tableChoices(tables, availability.data?.tables, selected, keeps);
  const tooSmall = selected.length > 0 && r.partySize > seatsOf(choices, selected);
  // A party can always sit at the tables it already has. New ones have to be there at that time.
  const blocked = dirty && unavailableChosen(choices, selected, keeps).length > 0;

  return {
    tables,
    saved,
    selected,
    setSelected,
    active,
    availability: availability.data?.tables,
    dirty,
    keeps,
    ready: selected.length > 0 && !tooSmall && !blocked,
    names: (ids: string[]) => ids.map((id) => tables.find((table) => table.id === id)?.name ?? id).join(", "),
  };
}

export type ChosenTables = ReturnType<typeof useChosenTables>;

/** A change the engine refused, shown next to the buttons it came from. */
type PanelFailure = { at: "actions" | "tables"; message: string } | null;

/** What the panel's buttons do to the reservation, and the refusal that came back from the last one. */
export function usePanelActions(venueId: string, r: Reservation, chosen: ChosenTables, onClose: () => void) {
  const actions = useReservationActions(venueId);
  // A change the engine refused, shown next to the buttons it came from: the panel stays open, so a passing notice
  // would be gone, or under the sheet, by the time the host looks for the reason.
  const [failure, setFailure] = useState<PanelFailure>(null);
  const { selected, saved, dirty, ready } = chosen;
  const target = { id: r.id, status: r.status, guest: r.guest, tables: saved };
  const failAt = (at: "actions" | "tables") => (message: string) => setFailure({ at, message });

  async function saveTables() {
    if (!dirty || !ready) return;
    setFailure(null);
    await actions.setTables(target, selected, { onError: failAt("tables") });
  }

  async function seat() {
    if (!ready) return;
    setFailure(null);
    if (dirty && !(await actions.setTables(target, selected, { quiet: true, onError: failAt("actions") }))) return;
    if (await actions.setStatus({ ...target, tables: selected }, "seated", { onError: failAt("actions") })) onClose();
  }

  async function change(status: string) {
    setFailure(null);
    if (await actions.setStatus(target, status, { onError: failAt("actions") })) onClose();
  }

  function choose(next: string[]) {
    setFailure(null);
    chosen.setSelected(next);
  }

  return { pending: actions.pending, cancel: () => actions.cancel(target), failure, saveTables, seat, change, choose };
}

export type PanelActions = ReturnType<typeof usePanelActions>;
