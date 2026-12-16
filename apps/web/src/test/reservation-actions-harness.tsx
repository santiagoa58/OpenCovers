import type { Reservation } from "@/lib/api";
import { useAgenda } from "@/hooks/use-agenda";
import { useReservationActions } from "@/hooks/use-reservation-actions";

/** A list of the day's reservations with one button per action, to try the actions on `target`. */
export function Harness({ target, date }: { target: Reservation; date: string }) {
  const { data } = useAgenda("v1", date);
  const actions = useReservationActions("v1");
  return (
    <div>
      <ul>
        {(data?.reservations ?? []).map((r) => (
          <li key={r.id}>
            {r.guest.name}: {r.status}
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => void actions.cancel(target)}>
        cancel
      </button>
      <button type="button" onClick={() => void actions.setStatus(target, "seated")}>
        seat
      </button>
      <button type="button" onClick={() => void actions.setTables(target, ["t2"])}>
        assign
      </button>
      <button type="button" onClick={() => void actions.setTables(target, [])}>
        clear
      </button>
      <button type="button" onClick={() => actions.announceCreated(target, "Reservation created")}>
        created
      </button>
      <button type="button" onClick={() => actions.announceEdited(target, "Reservation updated")}>
        edited
      </button>
    </div>
  );
}
