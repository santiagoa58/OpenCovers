import type { useReservationActions } from "@/hooks/use-reservation-actions";
import type { FloorTable } from "@/lib/api";
import { FloorRoom } from "./floor-room";
import { MovingBanner } from "./moving-banner";
import type { FloorData } from "./use-floor-data";
import type { FloorMove } from "./use-floor-move";

/** The reservation a table's party has, as far as the floor knows it when the day's list does not have it. */
function reservationAt(table: FloorTable, floor: FloorData) {
  const known = floor.byId(table.reservationId);
  return known ?? { id: table.reservationId as string, status: table.state === "seated" ? "seated" : "booked", guest: { name: table.guestName }, tables: [table.id] };
}

/** What the tables of the room do when they are tapped, dropped on, moved from or opened. */
function roomCallbacks(
  floor: FloorData,
  move: FloorMove,
  actions: ReturnType<typeof useReservationActions>,
  { readOnly, onOpenReservation }: { readOnly: boolean; onOpenReservation: (id: string) => void },
) {
  const tableOf = (tableId: string) => floor.tables.find((candidate) => candidate.id === tableId);
  return {
    onMove: (reservationId: string, targetTableId: string) => {
      const source = floor.tables.find((table) => table.reservationId === reservationId);
      void move.moveTo(reservationId, targetTableId, floor.byId(reservationId)?.tables ?? (source ? [source.id] : []));
    },
    onMoveRequest: readOnly
      ? undefined
      : (tableId: string) => {
          const table = tableOf(tableId);
          if (!table?.reservationId) return;
          move.startMove({
            reservationId: table.reservationId,
            guestName: table.guestName,
            partySize: table.partySize,
            tables: floor.byId(table.reservationId)?.tables ?? [table.id],
            source: table,
          });
        },
    onOpen: (tableId: string) => {
      const table = tableOf(tableId);
      if (table?.reservationId) onOpenReservation(table.reservationId);
    },
    onQuickStatus: readOnly
      ? undefined
      : (tableId: string, status: "seated" | "attended") => {
          const table = tableOf(tableId);
          if (table?.reservationId) void actions.setStatus(reservationAt(table, floor), status);
        },
  };
}

/** The room of the floor screen, with its actions and the banner of a party being moved. */
export function LiveRoom({
  venueId,
  floor,
  move,
  actions,
  readOnly,
  pointed,
  onTable,
  onOpenReservation,
}: {
  venueId: string;
  floor: FloorData;
  move: FloorMove;
  actions: ReturnType<typeof useReservationActions>;
  readOnly: boolean;
  pointed: string[] | null;
  onTable: (tableId: string) => void;
  onOpenReservation: (id: string) => void;
}) {
  const query = floor.floor;
  const moving = move.moving;
  return (
    <FloorRoom
      venueId={venueId}
      tables={floor.tables}
      bookingTables={floor.bookingTables}
      items={floor.items}
      availabilityError={floor.availabilityError}
      loading={query.isPending}
      error={query.isError && !query.data ? query.error : null}
      retrying={query.isRefetching}
      onRetry={() => void query.refetch()}
      onSeat={onTable}
      {...roomCallbacks(floor, move, actions, { readOnly, onOpenReservation })}
      moving={moving !== null}
      highlight={pointed ?? undefined}
      banner={moving && <MovingBanner moving={moving} onList={() => move.setMoveList(true)} onCancel={() => move.setMoving(null)} />}
    />
  );
}
