import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowRightLeftIcon,
  CalendarSearchIcon,
  ClockPlusIcon,
  EllipsisIcon,
  ListIcon,
  LayoutGridIcon,
  PlusIcon,
  PrinterIcon,
  RadioIcon,
  UserRoundCheckIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import { DayNav } from "@/components/day-nav";
import { PageHeader } from "@/components/layout/page-header";
import { canAddOpeningHours, useNavigation } from "@/components/layout/navigation";
import { AddOpeningHoursDialog } from "@/components/no-opening-hours";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TimeField } from "@/components/time-field";
import { WalkInDialog } from "@/components/reservation/walk-in-dialog";
import { NewReservationDialog } from "@/components/reservation/new-reservation-dialog";
import { ReservationPanel } from "@/components/reservation/reservation-panel";
import { PlanningConflictsBanner } from "@/components/floor/planning-conflicts-banner";
import { PacingView } from "@/components/pacing/pacing-view";
import { PreShiftView } from "@/components/preshift/pre-shift-view";
import { PrintReservationsDialog } from "@/components/printing/print-reservations-dialog";
import { toneOf } from "@/components/floor/floor-canvas";
import { FloorRoom } from "@/components/floor/floor-room";
import { FloorServiceList, LATE_AFTER_MINUTES, shownInService } from "@/components/floor/floor-service-list";
import { FreeTableDialog } from "@/components/floor/free-table-dialog";
import { MoveDialog } from "@/components/floor/move-dialog";
import { SeatingPlanDialog } from "@/components/floor/seating-plan-dialog";
import { useAgenda } from "@/hooks/use-agenda";
import { useFloor } from "@/hooks/use-floor";
import { useFloorItems } from "@/hooks/use-floor-items";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { api, type FloorTable, type Reservation } from "@/lib/api";
import { useT } from "@/i18n";
import { useTimeDisplay } from "@/lib/time-format";
import { useFloorMoment } from "@/lib/url-state";
import { cn } from "cn";

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** The party being moved to another table by tapping the plan. */
interface Moving {
  reservationId: string;
  guestName?: string;
  partySize?: number;
  from: string[];
  /** The table the move started from, for the list of targets. */
  source: FloorTable | null;
}

export function FloorView({ venueId, timezone }: { venueId: string; timezone?: string }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const nav = useNavigation();
  const readOnly = nav?.role === "read";
  const { date, time, live, setDate, setTime, goLive } = useFloorMoment(timezone);
  const actions = useReservationActions(venueId);
  const [bookingTable, setBookingTable] = useState<FloorTable | null>(null);
  const [bookingOpen, setBookingOpen] = useState(false);
  const [walkIn, setWalkIn] = useState<{ open: boolean; table: FloorTable | null }>({ open: false, table: null });
  const [printOpen, setPrintOpen] = useState(false);
  const [addingHours, setAddingHours] = useState(false);
  const [planDate, setPlanDate] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [freeTable, setFreeTable] = useState<FloorTable | null>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
  const [moveList, setMoveList] = useState(false);
  const [pointed, setPointed] = useState<string[] | null>(null);
  // On a narrow screen the room and the guest list share it one at a time.
  const [pane, setPane] = useState<"room" | "guests">("room");

  const { data, isPending, isError, error, isRefetching, refetch } = useFloor(venueId, date, time, live);
  const { data: itemsData } = useFloorItems(venueId);
  const agenda = useAgenda(venueId, date);
  // A table free at this instant can still be too short a gap for a full booking before the next party.
  const bookingAvailability = useQuery({
    queryKey: ["table-availability", venueId, date, time, 1],
    queryFn: () => api.getTableAvailability(venueId, date, time, 1),
    placeholderData: keepPreviousData,
  });

  const tables = data?.tables ?? [];
  const reservations = agenda.data?.reservations ?? [];
  const inService = shownInService(reservations, time);
  const tableNames = new Map(tables.map((table) => [table.id, table.name]));
  const bookability = new Map((bookingAvailability.data?.tables ?? []).map((table) => [table.id, table.available]));
  const now = minutes(time);
  const bookingTables = tables.map((table) => ({
    ...table,
    bookable: bookability.get(table.id),
    late: live && table.state === "reserved" && table.time !== undefined && now - minutes(table.time) >= LATE_AFTER_MINUTES,
  }));
  const seatedCovers = bookingTables.reduce((count, table) => {
    const tone = toneOf(table);
    return count + (tone === "seated" || tone === "overdue" ? (table.partySize ?? 0) : 0);
  }, 0);
  const items = itemsData?.items ?? [];
  const arriving = reservations
    .filter((r) => r.status === "booked")
    .sort((a, b) => Math.abs(minutes(a.time) - now) - Math.abs(minutes(b.time) - now))
    .slice(0, 8)
    .sort((a, b) => a.time.localeCompare(b.time));
  const byId = (id: string | undefined) => reservations.find((r) => r.id === id);
  const targetOf = (table: FloorTable) => {
    const known = byId(table.reservationId);
    return known ?? { id: table.reservationId as string, status: table.state === "seated" ? "seated" : "booked", guest: { name: table.guestName }, tables: [table.id] };
  };

  function startMove(from: { reservationId: string; guestName?: string; partySize?: number; tables: string[]; source: FloorTable | null }) {
    setOpenId(null);
    setPane("room");
    // On a phone the plan can be off screen when the move starts from the list or the panel.
    document.querySelector("[data-testid='floor-room']")?.scrollIntoView?.({ block: "start", behavior: "smooth" });
    setMoving({ reservationId: from.reservationId, guestName: from.guestName, partySize: from.partySize, from: from.tables, source: from.source });
  }

  async function moveTo(reservationId: string, targetTableId: string, from: string[]) {
    setMoveList(false);
    setMoving(null);
    await actions.setTables({ id: reservationId, status: "booked", tables: from }, [targetTableId]);
  }

  function onTable(tableId: string) {
    const table = tables.find((candidate) => candidate.id === tableId);
    if (!table) return;
    if (moving) {
      void moveTo(moving.reservationId, table.id, moving.from);
      return;
    }
    // Planning another time: a free table is somewhere to book. In the live room it can also take a party right now.
    if (live && !readOnly) {
      setFreeTable(table);
      return;
    }
    setBookingTable(table);
    setBookingOpen(true);
  }

  async function seatHere(reservation: Reservation, table: FloorTable) {
    setFreeTable(null);
    const held = reservation.tables ?? [];
    const moved = held.length === 1 && held[0] === table.id;
    if (!moved && !(await actions.setTables(reservation, [table.id], { quiet: true }))) return;
    await actions.setStatus({ ...reservation, tables: [table.id] }, "seated");
  }

  return (
    // A container: the room and the guest list sit side by side when this screen is wide enough, whatever else
    // (the sidebar, the assistant) shares the window with it.
    <div className="@container space-y-4 sm:space-y-6 print:space-y-0">
      <div data-testid="floor-controls" className="print:hidden">
        <PageHeader
          title={t("floor.title")}
          inline
          actions={
            <>
              {/* Below lg the + in the bottom bar offers these two. */}
              <Button className="max-lg:hidden" onClick={() => { setBookingTable(null); setBookingOpen(true); }}>
                <PlusIcon className="size-4" />
                {t("floor.plan.addReservation")}
              </Button>
              <Button variant="outline" className="max-lg:hidden" onClick={() => setWalkIn({ open: true, table: null })}>
                <UserRoundCheckIcon className="size-4" />
                {t("floor.plan.walkInNow")}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label={t("floor.more")}>
                    <EllipsisIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-52">
                  {!readOnly && (
                    <DropdownMenuItem onSelect={() => setPlanDate(date)}>
                      <ArrowRightLeftIcon />
                      {t("floor.draft.open")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => setPrintOpen(true)}>
                    <PrinterIcon />
                    {t("preshift.print")}
                  </DropdownMenuItem>
                  {/* Below lg the + in the bottom bar offers these two; a wide screen has no bar, so they are here. */}
                  {nav?.openFreeTimes && (
                    <DropdownMenuItem className="max-lg:hidden" onSelect={() => nav.openFreeTimes?.({ date })}>
                      <CalendarSearchIcon />
                      {t("layout.add.freeTimes")}
                    </DropdownMenuItem>
                  )}
                  {canAddOpeningHours(nav?.role) && (
                    <DropdownMenuItem className="max-lg:hidden" onSelect={() => setAddingHours(true)}>
                      <ClockPlusIcon />
                      {t("layout.hours.add")}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          }
        />
        <div className="mt-4 flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" data-testid="floor-filter-bar">
          <DayNav date={date} onChange={setDate} showToday={false} />
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <TimeField label={t("floor.mapTime")} value={time} onChange={setTime} step={15} className="w-32 shrink-0 bg-background sm:w-28" />
            {live ? (
              <span
                role="status"
                className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md bg-success-soft px-3 text-sm font-medium text-success"
              >
                <span aria-hidden="true" className="relative flex size-2">
                  <span className="absolute inline-flex size-full rounded-full bg-success opacity-60 motion-safe:animate-ping" />
                  <span className="relative inline-flex size-2 rounded-full bg-success" />
                </span>
                <span data-testid="floor-selected-time">
                  {t("floor.live")}
                  <span className="sr-only"> · {displayTime(time)}</span>
                </span>
              </span>
            ) : (
              <Button variant="outline" className="shrink-0 px-3" onClick={goLive}>
                <RadioIcon className="size-4" />
                {t("floor.now")}
              </Button>
            )}
            {/* On a phone the count sits beside the clock, so the colour key under it fits one line. */}
            {bookingTables.length > 0 && (
              <span data-testid="floor-covers" className="ml-auto inline-flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground tabular-nums sm:hidden">
                <UsersIcon className="size-4 shrink-0" aria-hidden="true" />
                <span aria-hidden="true" className="truncate">{t("floor.seatedShort", { count: seatedCovers })}</span>
                <span className="sr-only">{t("floor.seatedCovers", { count: seatedCovers })}</span>
              </span>
            )}
          </div>
          {!live && (
            <p className="text-sm text-muted-foreground sm:ml-1">
              <span data-testid="floor-selected-time" className="font-medium text-foreground tabular-nums">
                {t("floor.timeline.selected", { time: displayTime(time) })}
              </span>
              {" · "}
              {t("floor.snapshotHint")}
            </p>
          )}
        </div>
      </div>

      <div className="print:hidden">
        <PlanningConflictsBanner venueId={venueId} date={date} />
      </div>

      {/* One column when the screen is narrow: a switch keeps the room and the guest list one tap apart instead of a long scroll. */}
      <fieldset
        aria-label={t("floor.pane.label")}
        data-testid="floor-pane-switch"
        className="sticky top-[4.25rem] z-[6] grid grid-cols-2 gap-1 rounded-full border bg-card/95 p-1 shadow-sm backdrop-blur max-[18rem]:top-1 max-2xs:static @5xl:hidden print:hidden"
      >
        {(["room", "guests"] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={pane === id}
            onClick={() => setPane(id)}
            className={cn(
              "inline-flex min-h-10 min-w-0 items-center justify-center gap-2 rounded-full px-2 text-sm font-medium transition-colors max-2xs:gap-1 max-2xs:px-1",
              pane === id ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {id === "room" ? <LayoutGridIcon className="size-4 shrink-0 max-[18rem]:hidden" aria-hidden="true" /> : <UsersIcon className="size-4 shrink-0 max-[18rem]:hidden" aria-hidden="true" />}
            {t(id === "room" ? "floor.pane.room" : "floor.pane.guests")}
            {id === "guests" && inService > 0 && (
              <span
                data-testid="floor-pane-count"
                className={cn(
                  "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums",
                  pane === id ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-foreground",
                )}
              >
                <span aria-hidden="true">{inService}</span>
                <span className="sr-only">{t("floor.pane.parties", { count: inService })}</span>
              </span>
            )}
          </button>
        ))}
      </fieldset>

      <div className="grid items-start gap-6 @5xl:grid-cols-[minmax(0,1fr)_21rem] print:block">
        <div className={cn("min-w-0", pane !== "room" && "@max-5xl:hidden print:block")}>
        <FloorRoom
          venueId={venueId}
          tables={tables}
          bookingTables={bookingTables}
          items={items}
          availabilityError={bookingAvailability.isError}
          loading={isPending}
          error={isError && !data ? error : null}
          retrying={isRefetching}
          onRetry={() => void refetch()}
          onSeat={onTable}
          onMove={(reservationId, targetTableId) => {
            const source = tables.find((table) => table.reservationId === reservationId);
            void moveTo(reservationId, targetTableId, byId(reservationId)?.tables ?? (source ? [source.id] : []));
          }}
          onMoveRequest={
            readOnly
              ? undefined
              : (tableId) => {
                  const table = tables.find((candidate) => candidate.id === tableId);
                  if (!table?.reservationId) return;
                  startMove({
                    reservationId: table.reservationId,
                    guestName: table.guestName,
                    partySize: table.partySize,
                    tables: byId(table.reservationId)?.tables ?? [table.id],
                    source: table,
                  });
                }
          }
          onOpen={(tableId) => {
            const table = tables.find((candidate) => candidate.id === tableId);
            if (table?.reservationId) setOpenId(table.reservationId);
          }}
          onQuickStatus={
            readOnly
              ? undefined
              : (tableId, status) => {
                  const table = tables.find((candidate) => candidate.id === tableId);
                  if (table?.reservationId) void actions.setStatus(targetOf(table), status);
                }
          }
          moving={moving !== null}
          highlight={pointed ?? undefined}
          banner={
            moving && (
              <div
                role="status"
                data-testid="floor-moving"
                // Stays in view under the top bar while the plan is scrolled, so the way out is always at hand.
                className="sticky top-[4.5rem] z-[5] flex flex-wrap items-center justify-between gap-2 rounded-xl border border-tint/40 bg-accent px-4 py-2.5 text-sm text-accent-foreground shadow-md"
              >
                <span className="inline-flex min-w-0 items-center gap-2 font-medium">
                  <ArrowRightLeftIcon className="size-4 shrink-0" aria-hidden="true" />
                  {moving.guestName ? t("floor.moving.banner", { name: moving.guestName }) : t("floor.moving.bannerUnnamed")}
                </span>
                <span className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => setMoveList(true)}>
                    <ListIcon />
                    {t("floor.moving.list")}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setMoving(null)}>
                    <XIcon />
                    {t("floor.moving.cancel")}
                  </Button>
                </span>
              </div>
            )
          }
        />
        </div>

        <div
          className={cn(
            "min-w-0 @5xl:sticky @5xl:top-20 @5xl:max-h-[calc(100dvh-6rem)] @5xl:[&>aside]:max-h-[calc(100dvh-6rem)]",
            pane !== "guests" && "@max-5xl:hidden",
          )}
        >
          <FloorServiceList
            reservations={reservations}
            time={time}
            live={live}
            tableNames={tableNames}
            readOnly={readOnly}
            pending={actions.pending}
            onOpen={(reservation) => setOpenId(reservation.id)}
            onStatus={(reservation, status) => void actions.setStatus(reservation, status, { onNeedsTable: () => setOpenId(reservation.id) })}
            onPoint={setPointed}
            onOpenAgenda={nav ? () => nav.goTo("agenda") : undefined}
          />
        </div>
      </div>

      <div data-testid="floor-pacing" className="border-t pt-6 print:hidden">
        <PacingView
          venueId={venueId}
          date={date}
          time={time}
          onSelectTime={setTime}
        />
      </div>

      {/* Live, the guest list beside the room already says who is here and who is due. Planning another time, this
          is the full list for that moment, and each party in it opens its reservation as a table of the plan does. */}
      {data && (
        // Live, it is still what the browser prints.
        <div className={live ? "hidden print:block" : undefined} data-testid="floor-details">
          <PreShiftView venueId={venueId} date={date} time={time} floorTables={tables} onOpen={live ? undefined : setOpenId} />
        </div>
      )}

      {printOpen && (
        <PrintReservationsDialog
          venueId={venueId}
          date={date}
          initialScope="time"
          initialTime={time}
          floorTables={data?.tables}
          onClose={() => setPrintOpen(false)}
        />
      )}

      <AddOpeningHoursDialog venueId={venueId} open={addingHours} onOpenChange={setAddingHours} />

      {planDate && <SeatingPlanDialog venueId={venueId} date={planDate} onClose={() => setPlanDate(null)} />}

      <ReservationPanel
        venueId={venueId}
        reservationId={openId}
        onClose={() => setOpenId(null)}
        readOnly={readOnly}
        onMoveOnFloor={(reservation) =>
          startMove({
            reservationId: reservation.id,
            guestName: reservation.guest.name,
            partySize: reservation.partySize,
            tables: reservation.tables ?? [],
            source: tables.find((table) => table.reservationId === reservation.id) ?? null,
          })
        }
      />

      <FreeTableDialog
        table={freeTable}
        arriving={arriving}
        tableNames={tableNames}
        pending={actions.pending}
        onWalkIn={() => {
          setWalkIn({ open: true, table: freeTable });
          setFreeTable(null);
        }}
        onReserve={() => {
          setBookingTable(freeTable);
          setBookingOpen(true);
          setFreeTable(null);
        }}
        onSeatHere={(reservation) => freeTable && void seatHere(reservation, freeTable)}
        onClose={() => setFreeTable(null)}
      />

      <MoveDialog
        source={moveList && moving ? (moving.source ?? { id: "", name: "", seats: 0, zone: "", shape: "", posX: 0, posY: 0, rotation: 0, occupied: true, reservationId: moving.reservationId, guestName: moving.guestName, partySize: moving.partySize }) : null}
        tables={tables}
        pending={actions.pending}
        onMove={(reservationId, targetTableId) => void moveTo(reservationId, targetTableId, moving?.from ?? [])}
        onClose={() => setMoveList(false)}
      />

      <NewReservationDialog
        venueId={venueId}
        date={date}
        time={time}
        partySize={Math.min(bookingTable?.seats ?? 2, 2)}
        initialTableId={bookingTable?.id}
        open={bookingOpen}
        onOpenChange={(open) => {
          setBookingOpen(open);
          if (!open) setBookingTable(null);
        }}
      />
      <WalkInDialog
        venueId={venueId}
        open={walkIn.open}
        onOpenChange={(open) => setWalkIn((prev) => ({ open, table: open ? prev.table : null }))}
        tableId={walkIn.table?.id}
        tableName={walkIn.table?.name}
      />
    </div>
  );
}
