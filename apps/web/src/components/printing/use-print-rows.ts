import { useQueries, useQuery } from "@tanstack/react-query";
import { useAgenda } from "@/hooks/use-agenda";
import { useTables } from "@/hooks/use-tables";
import { api, type FloorTable, type Reservation, type Table } from "@/lib/api";
import { buildPreShift, buildReservationRows, rowsForFloorTime } from "@/lib/pre-shift";
import { isGone } from "@/components/agenda/agenda-list";
import type { PrintScope } from "./print-model";

type PrintRowsOptions = {
  venueId: string;
  date: string;
  scope: PrintScope;
  time: string;
  service: string;
  includeInactive: boolean;
  initialTime?: string;
  floorTables?: FloorTable[];
};

/** The floor at the chosen time: the one the dialog was opened with, or one asked for. */
function useFloorSnapshot({ venueId, date, scope, time, initialTime, floorTables }: PrintRowsOptions) {
  const original = scope === "time" && floorTables !== undefined && time === initialTime;
  const floor = useQuery({
    queryKey: ["floor", venueId, date, time],
    queryFn: () => api.getFloorPlan(venueId, date, time),
    enabled: scope === "time" && !original,
  });
  const pacing = useQuery({
    queryKey: ["pacing", venueId, date],
    queryFn: () => api.getPacing(venueId, date),
    enabled: scope === "time",
  });
  const ready = scope !== "time" || original || Boolean(floor.data);
  const tables = original ? (floorTables ?? []) : (floor.data?.tables ?? []);
  return { original, floor, pacing, ready, tables };
}

type Snapshot = ReturnType<typeof useFloorSnapshot>;

function missingReservationIds(snapshot: Snapshot, agendaReservations: Reservation[]): string[] {
  const agendaIds = new Set(agendaReservations.map((r) => r.id));
  const held = snapshot.tables
    .filter((table) => table.occupied && table.reservationId)
    .map((table) => table.reservationId as string);
  return [...new Set(held)].filter((id) => !agendaIds.has(id));
}

type Failing = { isError: boolean; data?: unknown; error: unknown };

/** The first of the queries that failed with nothing to show for it. */
function firstLoadError(failing: Failing[], missingError: unknown): unknown {
  const errors = failing.map((query) => (query.isError && !query.data ? query.error : null));
  return errors.find(Boolean) || missingError || null;
}

function useMissingReservations(venueId: string, agendaLoaded: boolean, ids: string[]) {
  return useQueries({
    queries: ids.map((id) => ({
      queryKey: ["reservation", venueId, id],
      queryFn: () => api.getReservation(venueId, id),
      enabled: agendaLoaded,
      retry: false,
      staleTime: 15_000,
    })),
  });
}

/** The parties the chosen scope lists: those at one time, or the day's (a service's) bookings. */
function listedRows(
  { scope, time, includeInactive }: PrintRowsOptions,
  selectedService: string,
  reservations: { agenda: Reservation[]; missing: Reservation[] },
  tables: Table[],
  snapshot: Snapshot,
) {
  if (scope === "time") {
    const booked = [...reservations.agenda, ...reservations.missing];
    return rowsForFloorTime(buildPreShift(booked, tables, null), time, snapshot.tables, snapshot.pacing.data?.pacing ?? []);
  }
  // TODO(print): With "include cancelled and no-show" on, the day is sorted by time only, so cancelled and no-show rows
  // sit between the real ones, and every original replaced by a joined party is listed as "Cancelled" beside the join.
  // Put the cancelled rows after the live ones, and leave out (or name) the parties a join replaced.
  return buildReservationRows(
    reservations.agenda.filter(
      (r) => (scope !== "service" || r.service === selectedService) && (includeInactive || !isGone(r)),
    ),
    tables,
  );
}

/** The parties a printout would list, with how loading them went. */
export function usePrintRows(options: PrintRowsOptions) {
  const { venueId, date, scope, service } = options;
  const agenda = useAgenda(venueId, date);
  const tables = useTables(venueId);
  const agendaReservations = agenda.data?.reservations ?? [];
  const services = [...new Set(agendaReservations.map((r) => r.service))];
  const selectedService = services.includes(service) ? service : (services[0] ?? "");
  const snapshot = useFloorSnapshot(options);
  const { floor, pacing } = snapshot;

  // The selected snapshot can still hold a previous day's reservation.
  const missingIds = scope === "time" && snapshot.ready ? missingReservationIds(snapshot, agendaReservations) : [];
  const missing = useMissingReservations(venueId, Boolean(agenda.data), missingIds);
  const missingReservations = missing.flatMap((query) => (query.data ? [query.data] : []));
  const rows = listedRows(
    options,
    selectedService,
    { agenda: agendaReservations, missing: missingReservations },
    tables.data?.tables ?? snapshot.tables,
    snapshot,
  );

  const timeLoading =
    scope === "time" &&
    ((!snapshot.original && floor.isPending) || pacing.isPending || missing.some((query) => query.isPending));
  const timeFailing: Failing[] = scope === "time" ? [...(snapshot.original ? [] : [floor]), pacing] : [];
  const missingError = scope === "time" ? missing.find((query) => query.isError)?.error : null;

  return {
    rows,
    services,
    selectedService,
    loading: agenda.isPending || tables.isPending || timeLoading,
    error: firstLoadError([agenda, tables, ...timeFailing], missingError),
    retrying: agenda.isRefetching || tables.isRefetching || floor.isRefetching || pacing.isRefetching,
    retry: () => {
      if (agenda.isError) void agenda.refetch();
      if (tables.isError) void tables.refetch();
      if (floor.isError) void floor.refetch();
      if (pacing.isError) void pacing.refetch();
      for (const query of missing) if (query.isError) void query.refetch();
    },
  };
}
