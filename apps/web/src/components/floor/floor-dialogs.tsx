import { AddOpeningHoursDialog } from "@/components/no-opening-hours";
import { PrintReservationsDialog } from "@/components/printing/print-reservations-dialog";
import { NewReservationDialog } from "@/components/reservation/new-reservation-dialog";
import { ReservationPanel } from "@/components/reservation/reservation-panel";
import { WalkInDialog } from "@/components/reservation/walk-in-dialog";
import type { useReservationActions } from "@/hooks/use-reservation-actions";
import type { FloorTable, Reservation } from "@/lib/api";
import { seatsWith, tablesWith } from "@/lib/layouts";
import { FreeTableDialog } from "./free-table-dialog";
import { MoveDialog } from "./move-dialog";
import type { FloorData } from "./use-floor-data";
import type { FloorDialogs as Dialogs } from "./use-floor-dialogs";
import type { FloorMove, Moving } from "./use-floor-move";

type Actions = ReturnType<typeof useReservationActions>;

interface DialogsProps {
  venueId: string;
  date: string;
  time: string;
  floor: FloorData;
  dialogs: Dialogs;
  move: FloorMove;
  actions: Actions;
  readOnly: boolean;
}

/** Seats a party at a free table, moving it there first when it holds other tables. */
async function seatHere(actions: Actions, reservation: Reservation, table: FloorTable) {
  const held = reservation.tables ?? [];
  const wanted = tablesWith(table);
  const there = held.length === wanted.length && wanted.every((id) => held.includes(id));
  if (!there && !(await actions.setTables(reservation, wanted, { quiet: true }))) return;
  await actions.setStatus({ ...reservation, tables: wanted }, "seated");
}

/** The table a move started from, or a stand-in for the list of targets when it started off the plan. */
function moveSource(moving: Moving): FloorTable {
  return (
    moving.source ?? {
      id: "",
      name: "",
      seats: 0,
      zone: "",
      shape: "",
      posX: 0,
      posY: 0,
      rotation: 0,
      occupied: true,
      reservationId: moving.reservationId,
      guestName: moving.guestName,
      partySize: moving.partySize,
    }
  );
}

/** Everything the floor opens over itself: printing, opening hours, a reservation, a free table, a move, a booking. */
export function FloorDialogs(props: DialogsProps) {
  const { venueId, date, time, floor, dialogs, move, readOnly } = props;
  return (
    <>
      {dialogs.printOpen && (
        <PrintReservationsDialog
          venueId={venueId}
          date={date}
          initialScope="time"
          initialTime={time}
          floorTables={floor.floor.data?.tables}
          onClose={() => dialogs.setPrintOpen(false)}
        />
      )}

      <AddOpeningHoursDialog venueId={venueId} open={dialogs.addingHours} onOpenChange={dialogs.setAddingHours} />

      <ReservationPanel
        venueId={venueId}
        reservationId={dialogs.openId}
        onClose={() => dialogs.setOpenId(null)}
        readOnly={readOnly}
        onMoveOnFloor={(reservation) =>
          move.startMove({
            reservationId: reservation.id,
            guestName: reservation.guest.name,
            partySize: reservation.partySize,
            tables: reservation.tables ?? [],
            source: floor.tables.find((table) => table.reservationId === reservation.id) ?? null,
          })
        }
      />

      <TableDialogs {...props} />
    </>
  );
}

/** What a tap on a free table and a move open, and the dialogs that book a table or take a walk-in. */
function TableDialogs({ venueId, date, time, floor, dialogs, move, actions }: DialogsProps) {
  const { freeTable, bookingTable, walkIn } = dialogs;
  const moving = move.moving;
  return (
    <>
      <FreeTableDialog
        table={freeTable}
        tables={floor.tables}
        arriving={floor.arriving}
        tableNames={floor.tableNames}
        pending={actions.pending}
        onWalkIn={() => {
          dialogs.setWalkIn({ open: true, table: freeTable });
          dialogs.setFreeTable(null);
        }}
        onReserve={() => {
          dialogs.book(freeTable);
          dialogs.setFreeTable(null);
        }}
        onSeatHere={(reservation) => {
          if (!freeTable) return;
          dialogs.setFreeTable(null);
          void seatHere(actions, reservation, freeTable);
        }}
        onClose={() => dialogs.setFreeTable(null)}
      />

      <MoveDialog
        source={move.moveList && moving ? moveSource(moving) : null}
        tables={floor.tables}
        pending={actions.pending}
        onMove={(reservationId, targetTableId) => void move.moveTo(reservationId, targetTableId, moving?.from ?? [])}
        onClose={() => move.setMoveList(false)}
      />

      <NewReservationDialog
        venueId={venueId}
        date={date}
        time={time}
        partySize={Math.min(bookingTable ? seatsWith(bookingTable) : 2, 2)}
        initialTableIds={bookingTable ? tablesWith(bookingTable) : undefined}
        open={dialogs.bookingOpen}
        onOpenChange={(open) => {
          dialogs.setBookingOpen(open);
          if (!open) dialogs.setBookingTable(null);
        }}
      />
      <WalkInDialog
        venueId={venueId}
        open={walkIn.open}
        onOpenChange={(open) => dialogs.setWalkIn((prev) => ({ open, table: open ? prev.table : null }))}
        tableId={walkIn.table?.id}
        tableName={walkIn.table?.name}
        joined={walkIn.table?.joined}
      />
    </>
  );
}
