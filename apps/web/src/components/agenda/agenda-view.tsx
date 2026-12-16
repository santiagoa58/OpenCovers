import { useState } from "react";
import { cn } from "cn";
import { CalendarPlusIcon, ChevronRightIcon, PrinterIcon, SearchIcon } from "lucide-react";
import { DayNav } from "@/components/day-nav";
import { PrintReservationsDialog } from "@/components/printing/print-reservations-dialog";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AssignTablesDialog } from "@/components/reservation/assign-tables-dialog";
import { CancelReservationDialog } from "@/components/reservation/cancel-reservation-dialog";
import { EditReservationDialog } from "@/components/reservation/edit-reservation-dialog";
import { ReservationPanel } from "@/components/reservation/reservation-panel";
import { ReservationTraceDialog } from "@/components/reservation/reservation-trace-dialog";
import { NewReservationDialog } from "@/components/reservation/new-reservation-dialog";
import { WalkInDialog } from "@/components/reservation/walk-in-dialog";
import { EmptyState } from "@/components/empty-state";
import { NoOpeningHours, useNoOpeningHours } from "@/components/no-opening-hours";
import { AsyncContent } from "@/components/async-content";
import { useNavigation } from "@/components/layout/navigation";
import { useAgenda } from "@/hooks/use-agenda";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { useTables } from "@/hooks/use-tables";
import { useVenues } from "@/hooks/use-venues";
import { type MessageKey, useT } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { longDate, nextQuarter, venueNow } from "@/lib/date";
import { useUrlDate } from "@/lib/url-state";
import { ReservationRow } from "./reservation-row";

function groupByService(reservations: Reservation[]) {
  const groups: { service: string; items: Reservation[] }[] = [];
  for (const r of reservations) {
    const group = groups.find((g) => g.service === r.service);
    if (group) group.items.push(r);
    else groups.push({ service: r.service, items: [r] });
  }
  return groups;
}

type FilterId = "all" | "arriving" | "seated" | "finished" | "needsTable";

const FILTERS: { id: FilterId; labelKey: MessageKey }[] = [
  { id: "all", labelKey: "agenda.filter.all" },
  { id: "arriving", labelKey: "agenda.filter.arriving" },
  { id: "seated", labelKey: "agenda.filter.seated" },
  { id: "finished", labelKey: "agenda.filter.finished" },
  { id: "needsTable", labelKey: "agenda.stat.needsTable" },
];

export function AgendaView({ venueId }: { venueId: string }) {
  const t = useT();
  const [date, setDate] = useUrlDate();
  const [walkInOpen, setWalkInOpen] = useState(false);
  // The time a booking taken from the agenda starts from; null while its form is closed.
  const [bookingAt, setBookingAt] = useState<string | null>(null);
  const timezone = useVenues().data?.venues.find((venue) => venue.id === venueId)?.timezone;
  const [printOpen, setPrintOpen] = useState(false);
  const [editing, setEditing] = useState<Reservation | null>(null);
  const [assigning, setAssigning] = useState<Reservation | null>(null);
  const [cancelling, setCancelling] = useState<Reservation | null>(null);
  const [tracing, setTracing] = useState<Reservation | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const [showGone, setShowGone] = useState(false);
  const readOnly = useNavigation()?.role === "read";
  const noHours = useNoOpeningHours(venueId);
  const actions = useReservationActions(venueId);
  const { data, isPending, isError, error, isRefetching, refetch } = useAgenda(venueId, date);
  const reservations = data?.reservations ?? [];
  const { data: tablesData } = useTables(venueId);
  const tableNames = new Map((tablesData?.tables ?? []).map((table) => [table.id, table.name]));

  const active = reservations.filter((r) => ["booked", "seated", "attended"].includes(r.status));
  const needTable = active.filter(
    (r) => ["booked", "seated"].includes(r.status) && (r.tables ?? []).length === 0,
  ).length;
  const counts: Record<FilterId, number> = {
    all: active.length,
    arriving: reservations.filter((r) => r.status === "booked").length,
    seated: reservations.filter((r) => r.status === "seated").length,
    finished: reservations.filter((r) => r.status === "attended").length,
    needsTable: needTable,
  };
  const words = query.trim().toLocaleLowerCase();
  const visible = reservations.filter((r) => {
    if (filter === "arriving" && r.status !== "booked") return false;
    if (filter === "seated" && r.status !== "seated") return false;
    if (filter === "finished" && r.status !== "attended") return false;
    if (filter === "needsTable" && !(["booked", "seated"].includes(r.status) && (r.tables ?? []).length === 0)) return false;
    if (!words) return true;
    const haystack = [r.guest.name, r.guest.contact, ...(r.tables ?? []).map((id) => tableNames.get(id) ?? "")];
    return haystack.some((text) => text?.toLocaleLowerCase().includes(words));
  });
  // The day's list is the bookings that are still alive. The cancelled and the no-shows wait in a folded group
  // below it, so the counts above match the rows under them; a search opens the group.
  const isGone = (r: Reservation) => r.status === "cancelled" || r.status === "no_show";
  const groups = groupByService(visible.filter((r) => !isGone(r)));
  const gone = visible.filter(isGone);
  const goneOpen = showGone || words !== "" || groups.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("agenda.title")}
        description={<span className="inline-block first-letter:uppercase max-sm:hidden">{longDate(date)}</span>}
        actions={
          <>
            {/* On a phone the day and Print share one row: Print is its icon there, with its name for a screen reader. */}
            <div className="flex w-full min-w-0 items-center gap-2 max-2xs:flex-wrap sm:w-auto">
              <DayNav date={date} onChange={setDate} />
              <Button variant="outline" className="shrink-0 max-sm:size-11 max-sm:px-0" onClick={() => setPrintOpen(true)}>
                <PrinterIcon aria-hidden="true" className="size-4" />
                <span className="max-sm:sr-only">{t("preshift.print")}</span>
              </Button>
            </div>
            {/* A phone and a tablet add from the bottom bar; a wide screen has no bar, so the two actions are here. */}
            <Button variant="outline" className="max-lg:hidden" onClick={() => setWalkInOpen(true)}>
              {t("agenda.walkIn")}
            </Button>
            {!readOnly && (
              <Button
                className="max-lg:hidden"
                onClick={() => {
                  const now = new Date();
                  const clock = timezone ? venueNow(timezone, now).time : `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
                  setBookingAt(nextQuarter(clock));
                }}
              >
                <CalendarPlusIcon aria-hidden="true" className="size-4" />
                {t("floor.plan.addReservation")}
              </Button>
            )}
          </>
        }
      />

      <AsyncContent
        loading={isPending}
        error={isError && !data ? error : null}
        retrying={isRefetching}
        onRetry={() => void refetch()}
        what={t("agenda.loadWhat")}
        empty={reservations.length === 0}
        loadingContent={
          <div className="space-y-3">
            <div className="flex gap-2">
              {[0, 1, 2, 3].map((n) => <Skeleton key={n} className="h-10 w-28 rounded-full" />)}
            </div>
            <Skeleton className="h-64 w-full" />
          </div>
        }
        emptyContent={
          // An empty day in a venue with no opening hours is not "nothing booked yet": nothing can be.
          noHours ? (
            <NoOpeningHours venueId={venueId} />
          ) : (
            <EmptyState
              icon={CalendarPlusIcon}
              title={t("agenda.empty.title")}
              description={t("agenda.empty.description")}
            />
          )
        }
      >
          <div className="space-y-3">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              {/* The day's counts are also its filters: one tap narrows the list to who is still to arrive or seated. */}
              <fieldset
                aria-label={t("agenda.filter.label")}
                data-testid="agenda-filters"
                className="-mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
              >
                {FILTERS.filter(({ id }) => id !== "needsTable" || needTable > 0).map(({ id, labelKey }) => {
                  const on = filter === id;
                  const danger = id === "needsTable";
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setFilter(on ? "all" : id)}
                      className={cn(
                        "inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium outline-none transition-[background-color,color,border-color,transform] duration-200 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95 sm:h-9",
                        on
                          ? danger
                            ? "border-destructive-solid bg-destructive-solid text-white"
                            : "border-primary bg-primary text-primary-foreground"
                          : danger
                            ? "border-transparent bg-danger-soft text-destructive hover:brightness-95"
                            : "bg-card text-foreground hover:bg-accent hover:text-accent-foreground",
                      )}
                    >
                      <span>{t(labelKey)}</span>
                      <span className={cn("tabular-nums", on ? "opacity-80" : danger ? "" : "text-muted-foreground")}>{counts[id]}</span>
                    </button>
                  );
                })}
              </fieldset>
              <div className="relative md:w-72">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t("agenda.search")}
                  aria-label={t("agenda.search")}
                  className="pl-9"
                />
              </div>
            </div>
            {groups.length > 1 && (
              <p className="px-1 text-sm text-muted-foreground tabular-nums" data-testid="agenda-summary">
                {t("agenda.bookings", { count: active.length })} ·{" "}
                {t("agenda.covers", { count: active.reduce((n, r) => n + r.partySize, 0) })}
              </p>
            )}
          </div>

          {groups.length === 0 && gone.length === 0 && (
            <div className="rounded-xl border border-dashed bg-card px-6 py-10 text-center">
              <p className="font-medium">{t("agenda.noMatches")}</p>
              <Button
                variant="link"
                className="mt-1"
                onClick={() => {
                  setFilter("all");
                  setQuery("");
                }}
              >
                {t("agenda.clearFilters")}
              </Button>
            </div>
          )}

          {groups.map((group) => (
            <section key={group.service} className="space-y-2">
              <div className="flex items-baseline justify-between gap-3 px-1">
                <h2 className="font-display text-lg first-letter:uppercase">{group.service || t("agenda.service")}</h2>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {t("agenda.bookings", { count: group.items.length })} ·{" "}
                  {t("agenda.covers", { count: group.items.reduce((n, r) => n + r.partySize, 0) })}
                </span>
              </div>
              <ul className="@container/agenda divide-y overflow-hidden rounded-xl border bg-card">
                {group.items.map((r) => (
                  <ReservationRow
                    key={r.id}
                    reservation={r}
                    tableNames={tableNames}
                    onAssign={() => setAssigning(r)}
                    onCancel={() => setCancelling(r)}
                    onStatus={(status) => void actions.setStatus(r, status, { onNeedsTable: () => setAssigning(r) })}
                    onEdit={() => setEditing(r)}
                    onTrace={() => setTracing(r)}
                    onOpen={() => setOpenId(r.id)}
                    readOnly={readOnly}
                  />
                ))}
              </ul>
            </section>
          ))}

          {gone.length > 0 && (
            <section className="space-y-2" data-testid="agenda-gone">
              <button
                type="button"
                aria-expanded={goneOpen}
                onClick={() => setShowGone(!goneOpen)}
                className="flex min-h-10 w-full items-center gap-2 rounded-lg px-1 text-left text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <ChevronRightIcon className={cn("size-4 transition-transform", goneOpen && "rotate-90")} aria-hidden="true" />
                {t("agenda.gone", { count: gone.length })}
              </button>
              {goneOpen && (
                <ul className="@container/agenda divide-y overflow-hidden rounded-xl border bg-card">
                  {gone.map((r) => (
                    <ReservationRow
                      key={r.id}
                      reservation={r}
                      tableNames={tableNames}
                      onAssign={() => setAssigning(r)}
                      onCancel={() => setCancelling(r)}
                      onStatus={(status) => void actions.setStatus(r, status, { onNeedsTable: () => setAssigning(r) })}
                      onEdit={() => setEditing(r)}
                      onTrace={() => setTracing(r)}
                      onOpen={() => setOpenId(r.id)}
                      readOnly={readOnly}
                    />
                  ))}
                </ul>
              )}
            </section>
          )}
      </AsyncContent>

      {printOpen && (
        <PrintReservationsDialog venueId={venueId} date={date} initialScope="day" onClose={() => setPrintOpen(false)} />
      )}
      <WalkInDialog venueId={venueId} open={walkInOpen} onOpenChange={setWalkInOpen} />
      <NewReservationDialog
        venueId={venueId}
        date={date}
        time={bookingAt ?? ""}
        partySize={2}
        open={bookingAt !== null}
        onOpenChange={(next) => !next && setBookingAt(null)}
      />
      <AssignTablesDialog
        venueId={venueId}
        reservation={assigning}
        onOpenChange={(open) => {
          if (!open) setAssigning(null);
        }}
      />
      <CancelReservationDialog
        reservation={cancelling}
        pending={actions.pending}
        onConfirm={() => cancelling && void actions.cancel(cancelling).finally(() => setCancelling(null))}
        onClose={() => setCancelling(null)}
      />
      <EditReservationDialog
        venueId={venueId}
        reservation={editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      />
      <ReservationPanel venueId={venueId} reservationId={openId} onClose={() => setOpenId(null)} readOnly={readOnly} />
      <ReservationTraceDialog
        venueId={venueId}
        reservation={tracing}
        onOpenChange={(open) => {
          if (!open) setTracing(null);
        }}
      />
    </div>
  );
}

