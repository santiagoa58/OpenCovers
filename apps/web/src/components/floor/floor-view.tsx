import { useState } from "react";
import { useNavigation } from "@/components/layout/navigation";
import { NeedTableNotice } from "@/components/layouts/need-table";
import { PacingView } from "@/components/pacing/pacing-view";
import { PreShiftView } from "@/components/preshift/pre-shift-view";
import { UnfinishedPlanBanner } from "@/components/seating-plan/plan-entry";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useFloorMoment, type FloorMoment } from "@/lib/url-state";
import { FloorFilterBar, FloorHeader } from "./floor-controls";
import { FloorDialogs } from "./floor-dialogs";
import { FloorPanes, type FloorPane } from "./floor-panes";
import { FloorServiceList } from "./floor-service-list";
import { LiveRoom } from "./live-room";
import { PlanningConflictsBanner } from "./planning-conflicts-banner";
import { useDayStart } from "./use-day-start";
import { useFloorData, type FloorData } from "./use-floor-data";
import { useFloorDialogs, type FloorDialogs as FloorDialogState } from "./use-floor-dialogs";
import { useFloorMove, type FloorMove } from "./use-floor-move";

/**
 * A tap on a free table: the party being moved goes there; otherwise it is somewhere to book, or in the live room a
 * table that can also take a party right now.
 */
function tableTap({
  floor,
  move,
  dialogs,
  takesPartyNow,
}: {
  floor: FloorData;
  move: FloorMove;
  dialogs: FloorDialogState;
  takesPartyNow: boolean;
}) {
  return (tableId: string) => {
    const table = floor.tables.find((candidate) => candidate.id === tableId);
    if (!table) return;
    if (move.moving) {
      void move.moveTo(move.moving.reservationId, table.id, move.moving.from);
      return;
    }
    if (takesPartyNow) dialogs.setFreeTable(table);
    else dialogs.book(table);
  };
}

export function FloorView({ venueId, timezone }: { venueId: string; timezone?: string }) {
  const nav = useNavigation();
  const readOnly = nav?.role === "read";
  const moment = useDayStart(venueId, useFloorMoment(timezone));
  const { date, time, live } = moment;
  const planningAnotherDay = date !== moment.today;
  const actions = useReservationActions(venueId);
  const floor = useFloorData(venueId, moment);
  const dialogs = useFloorDialogs();
  const [pointed, setPointed] = useState<string[] | null>(null);
  // On a narrow screen the room and the guest list share it one at a time.
  const [pane, setPane] = useState<FloorPane>("room");
  const move = useFloorMove({
    tables: floor.tables,
    actions,
    onStart: () => {
      dialogs.setOpenId(null);
      setPane("room");
    },
  });

  const onTable = tableTap({ floor, move, dialogs, takesPartyNow: live && !readOnly });

  return (
    // A container: the room and the guest list sit side by side when this screen is wide enough, whatever else
    // (the sidebar, the assistant) shares the window with it.
    <div className="@container space-y-4 sm:space-y-6 print:space-y-0">
      <div data-testid="floor-controls" className="print:hidden">
        <FloorHeader date={date} dialogs={dialogs} />
        <FloorFilterBar venueId={venueId} moment={moment} floor={floor} />
      </div>

      <div className="space-y-3 empty:hidden print:hidden">
        {floor.layouts.data && <NeedTableNotice days={floor.layouts.data.needTable} date={date} />}
        <UnfinishedPlanBanner venueId={venueId} date={date} />
        <PlanningConflictsBanner venueId={venueId} date={date} />
      </div>

      {/* Planning another day, the busy times come first: they say which time is worth looking at. */}
      {planningAnotherDay && <FloorPacing venueId={venueId} moment={moment} />}

      <FloorPanes
        pane={pane}
        onPane={setPane}
        inService={floor.inService}
        room={
          <LiveRoom
            venueId={venueId}
            floor={floor}
            move={move}
            actions={actions}
            readOnly={readOnly}
            pointed={pointed}
            onTable={onTable}
            onOpenReservation={dialogs.setOpenId}
          />
        }
        guests={
          <FloorGuests
            moment={moment}
            floor={floor}
            actions={actions}
            readOnly={readOnly}
            onOpenReservation={dialogs.setOpenId}
            onPoint={setPointed}
          />
        }
      />

      <FloorDayDetails venueId={venueId} moment={moment} floor={floor} onOpenReservation={dialogs.setOpenId} />

      <FloorDialogs venueId={venueId} date={date} time={time} floor={floor} dialogs={dialogs} move={move} actions={actions} readOnly={readOnly} />
    </div>
  );
}

/** The busy times of the day; picking one shows the room then. */
function FloorPacing({ venueId, moment }: { venueId: string; moment: FloorMoment }) {
  return (
    <div data-testid="floor-pacing" className={moment.date === moment.today ? "border-t pt-6 print:hidden" : "print:hidden"}>
      <PacingView venueId={venueId} date={moment.date} time={moment.time} onSelectTime={moment.setTime} />
    </div>
  );
}

/** Under the room: the pacing of today, and the list of parties at the moment shown. */
function FloorDayDetails({
  venueId,
  moment,
  floor,
  onOpenReservation,
}: {
  venueId: string;
  moment: FloorMoment;
  floor: FloorData;
  onOpenReservation: (id: string) => void;
}) {
  const { date, time, live } = moment;
  return (
    <>
      {date === moment.today && <FloorPacing venueId={venueId} moment={moment} />}

      {/* Live, the guest list beside the room already says who is here and who is due. Planning another time, this
          is the full list for that moment, and each party in it opens its reservation as a table of the plan does. */}
      {floor.floor.data && (
        // Live, it is still what the browser prints.
        <div className={live ? "hidden print:block" : undefined} data-testid="floor-details">
          <PreShiftView venueId={venueId} date={date} time={time} floorTables={floor.tables} onOpen={live ? undefined : onOpenReservation} />
        </div>
      )}
    </>
  );
}

/** The parties of the moment beside the room, each one tap away from being seated or having the visit ended. */
function FloorGuests({
  moment,
  floor,
  actions,
  readOnly,
  onOpenReservation,
  onPoint,
}: {
  moment: FloorMoment;
  floor: FloorData;
  actions: ReturnType<typeof useReservationActions>;
  readOnly: boolean;
  onOpenReservation: (id: string) => void;
  onPoint: (tableIds: string[] | null) => void;
}) {
  const nav = useNavigation();
  return (
    <FloorServiceList
      reservations={floor.reservations}
      time={moment.time}
      live={moment.live}
      tableNames={floor.tableNames}
      readOnly={readOnly}
      pending={actions.pending}
      onOpen={(reservation) => onOpenReservation(reservation.id)}
      onStatus={(reservation, status) => void actions.setStatus(reservation, status, { onNeedsTable: () => onOpenReservation(reservation.id) })}
      onPoint={onPoint}
      onOpenAgenda={nav ? () => nav.goTo("agenda") : undefined}
    />
  );
}
