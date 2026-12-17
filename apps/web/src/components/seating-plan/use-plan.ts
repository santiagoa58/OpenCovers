import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, type QueryClient, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTables } from "@/hooks/use-tables";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { t } from "@/i18n";
import { api, ApiError, type PlanApply, type Reservation, type SeatFirst, type Table } from "@/lib/api";
import { shiftIso } from "@/lib/date";
import { changedRows, checkRequest, inverseRequest, applyRequest, keptAfterSave, leftDay, mailedRows, planRows, refOf, replacedBy, type Plan, type PlanRow } from "@/lib/seating-draft";
import { toast } from "@/lib/toast";
import { errorMessage, isApiError } from "@/lib/error-message";
import { readUrlParam, setUrlParams } from "@/lib/url-state";
import { NO_ENTRY, planKey, useSeatingStore, type SentPlan } from "@/stores/seating-store";
import { roomAt, roomWith, tablesOverDay } from "./day-room";
import { useDayStretches } from "./use-day-tables";
import { countProblems, planMarks, sawChange, shownProblems } from "./plan-problems";

type TurnTimes = Parameters<typeof planRows>[2];

/** A colleague's booking reaches an open worksheet within this time, without anybody pressing anything. */
const REFRESH_MS = 20_000;
/** A run of taps on "15 minutes more" is one question to the engine, not one per tap. */
const SETTLE_MS = 200;

export const dayKey = (venueId: string, date: string) => ["seating-day", venueId, date];
/** The day with its neighbours: a party of last night can still hold a table after midnight. */
export const readDay = (venueId: string, date: string) => api.searchReservations(venueId, shiftIso(date, -1), shiftIso(date, 2));

function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** The reservations that could be read. Outside the hook, so the list stays the same one while nothing changes. */
const readOnes = (results: { data?: Reservation }[]): Reservation[] => results.flatMap(({ data }) => (data ? [data] : []));

/** The stored day with its neighbours, and the rows of the plan drawn over it. */
function useDayRows(venueId: string, date: string, plan: Plan, turnTimes: TurnTimes) {
  const day = useQuery({
    queryKey: dayKey(venueId, date),
    queryFn: () => readDay(venueId, date),
    staleTime: 0,
    refetchInterval: REFRESH_MS,
  });
  const nearby = useMemo(() => day.data?.reservations ?? [], [day.data]);
  const stored = useMemo(() => nearby.filter((row) => row.date === date), [nearby, date]);
  const left = useQueries({
    queries: (day.data ? leftDay(plan, stored) : []).map((id) => ({
      queryKey: ["reservation", venueId, id],
      queryFn: () => api.getReservation(venueId, id),
    })),
    combine: readOnes,
  });
  const rows = useMemo(() => (day.data ? planRows(plan, stored, turnTimes, left) : []), [plan, stored, turnTimes, left, day.data]);
  return { day, nearby, rows };
}

/** What the engine says about the rows as they stand, asked once a run of changes has settled. */
function useCheck(venueId: string, date: string, plan: Plan, rows: PlanRow[], seatFirst: SeatFirst, ready: boolean, dayReadAt: number) {
  const body = useMemo(() => JSON.stringify(checkRequest(plan, rows, date, "check", seatFirst)), [plan, rows, date, seatFirst]);
  const asked = useSettled(body, SETTLE_MS);
  const check = useQuery({
    // Asked again whenever the day was read again: a table may have been taken although the plan is the same.
    queryKey: ["seating-check", venueId, date, asked, dayReadAt],
    queryFn: ({ signal }) => api.checkSeatingPlan(venueId, JSON.parse(asked), signal),
    enabled: ready,
    placeholderData: keepPreviousData,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 60_000,
  });
  const fresh = ready && asked === body && check.isSuccess && !check.isPlaceholderData;
  return { check, fresh };
}

/** The first thing that went wrong while reading, for a part that has nothing to show yet. */
const readError = (...reads: { data?: unknown; error: unknown }[]) => reads.map((read) => (read.data ? null : read.error)).find(Boolean) || null;

/**
 * The rooms of the day: the tables of the venue as the layout on in each stretch of it makes them, each from the minute
 * that stretch begins. Not known until every one of those layouts is.
 */
function useDayRoom(venueId: string, date: string, tables: Table[] | undefined) {
  const day = useDayStretches(venueId, date);
  const { stretches } = day;
  const rooms = useMemo(
    () => (stretches && tables ? stretches.map(({ from, changes }) => ({ from, tables: roomWith(tables, changes) })) : []),
    [stretches, tables],
  );
  const dayTables = useMemo(() => tablesOverDay(rooms), [rooms]);
  const tablesAt = useCallback((minute: number) => roomAt(rooms, minute), [rooms]);
  const tablesOfDay = {
    /** Every table that is in the room at some time of the day: the schedule has a line for each. */
    dayTables,
    /** The room at a minute of the day: the tables the layout on then makes. */
    roomAt: tablesAt,
  };
  return { tables: tablesOfDay, day };
}

/** Read the day again once the engine has said something changed in it. */
function useRefetchWhen(unread: boolean, refetch: () => unknown) {
  useEffect(() => {
    if (unread) void refetch();
  }, [unread, refetch]);
}

/** One day's plan as it stands: the draft over the stored day, and what the engine says about it. */
export function usePlan(venueId: string, date: string) {
  const key = planKey(venueId, date);
  const entry = useSeatingStore((state) => state.entries[key]) ?? NO_ENTRY;
  const tables = useTables(venueId);
  const room = useDayRoom(venueId, date, tables.data?.tables);
  const config = useVenueConfig(venueId);
  const turnTimes = config.data?.turnTimes;
  const { plan, seatFirst } = entry;
  const { day, nearby, rows } = useDayRows(venueId, date, plan, turnTimes);
  const ready = Boolean(day.data && tables.data && config.data);
  const { check, fresh } = useCheck(venueId, date, plan, rows, seatFirst, ready, day.dataUpdatedAt);

  const byRef = new Map(rows.map((row) => [row.ref, row]));
  const elsewhere = rows.filter((row) => row.elsewhere !== null);
  const problems = shownProblems(check.data, byRef);
  const unread = fresh && sawChange(check.data) && elsewhere.length === 0;
  useRefetchWhen(unread, day.refetch);

  const { waiting, conflicts, needTable } = countProblems(problems, elsewhere, byRef);
  const present = rows.filter((row) => row.elsewhere !== "gone");
  return {
    key,
    entry,
    rows,
    nearby,
    /** Every table of the venue, closed ones and extra ones included: what a party may be named at or moved to. */
    tables: tables.data?.tables ?? [],
    ...room.tables,
    turnTimes,
    sendsEmail: Boolean(config.data?.notificationsEnabled && config.data.resendConfigured),
    changed: changedRows(rows),
    problems,
    elsewhere,
    marks: planMarks(problems, elsewhere, rows),
    /** Parties that need a table, and what cannot be as it is. The plan can be applied when both are 0. */
    waiting,
    conflicts,
    /** Parties the plan has not touched that need a new table. They do not keep the plan from being saved. */
    needTable,
    overbooking: new Map((check.data?.parties ?? []).flatMap((party) => (party.overbooking ? [[refOf(party), party.overbooking] as const] : []))),
    parties: present.length,
    guests: present.reduce((sum, row) => sum + row.partySize, 0),
    /** The engine has answered for the plan exactly as it is on screen. */
    fresh: fresh && !unread,
    checkError: check.isError ? check.error : null,
    recheck: () => void check.refetch(),
    pending: day.isPending || tables.isPending || config.isPending || room.day.pending,
    error: readError(day, tables, config) || room.day.error,
    reload: () => void Promise.all([day.refetch(), tables.refetch(), config.refetch(), room.day.refetch()]),
    reloading: day.isRefetching || tables.isRefetching || config.isRefetching || room.day.refetching,
  };
}

export type PlanState = ReturnType<typeof usePlan>;

/** Take an applied plan back. It runs after the worksheet has closed, so it uses nothing of a component. */
export async function undoPlan(queryClient: QueryClient, venueId: string, body: PlanApply): Promise<void> {
  try {
    await api.applySeatingPlan(venueId, body, crypto.randomUUID());
    toast.success(t("undo.planUndone"));
  } catch (error) {
    const changedSince = isApiError(error, "reservation_changed");
    toast.error(changedSince ? t("undo.planFailed") : errorMessage(error, t("undo.planNotUndone")));
  } finally {
    void queryClient.invalidateQueries();
  }
}

/** The engine answered, and the answer is no. Anything else leaves open whether the plan was applied. */
const refused = (error: unknown) => error instanceof ApiError && [400, 404, 409, 422].includes(error.status);

/** How many reservations a plan that was saved made and changed, and how many of them wait for a table. */
function countsOf(body: PlanApply) {
  const without = [...body.create, ...body.changes].filter((party) => party.tables?.length === 0).length;
  return { booked: body.create.length, changed: body.changes.length, without };
}

/** Make the plan real. The worksheet closes when the engine has taken it, and stays as it is when it has not. */
export function useApplyPlan(venueId: string, date: string, state: PlanState) {
  const queryClient = useQueryClient();
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  // The day as it was when the plan was sent: what Undo goes back to. A plan sent before a reload has none.
  const before = useRef<{ rows: PlanRow[]; replaced: Reservation[] } | null>(null);
  const { setSent, keep, showSaved } = useSeatingStore.getState();

  async function send(sent: SentPlan) {
    setSending(true);
    setFailure(null);
    try {
      const applied = await api.applySeatingPlan(venueId, sent.body, sent.key);
      const was = before.current;
      const undo = was && {
        venueId,
        body: inverseRequest(was.rows, date, applied, was.replaced),
        emails: mailedRows(was.rows, state.sendsEmail).map((row) => row.name || row.contact),
      };
      // The instructions of the day stay for the next time the plan is opened.
      keep(state.key, keptAfterSave(useSeatingStore.getState().entries[state.key]?.plan ?? state.entry.plan, applied));
      void queryClient.invalidateQueries();
      showSaved({ date, ...countsOf(sent.body), emails: undo ? undo.emails.length : null, undo });
      // Unless another day was opened meanwhile, the screen behind shows the day that was saved.
      if (readUrlParam("plan") === date) setUrlParams({ plan: null, date });
    } catch (error) {
      if (refused(error)) {
        setSent(state.key, null);
        setFailure(error);
        state.reload();
      }
    } finally {
      setSending(false);
    }
  }

  return {
    sending,
    failure,
    clearFailure: () => setFailure(null),
    apply: () => {
      const replaced = new Set(replacedBy(state.entry.plan).map((party) => party.id));
      before.current = { rows: state.rows, replaced: state.nearby.filter((row) => replaced.has(row.id)) };
      const sent = {
        key: crypto.randomUUID(),
        body: applyRequest(state.entry.plan, state.rows, date),
      };
      // Written down before it leaves, so a reload in the middle asks about this plan and does not send a second one.
      setSent(state.key, sent);
      return send(sent);
    },
    /** Send the very same request again: the engine answers what it answered the first time. */
    again: () => (state.entry.sent ? send(state.entry.sent) : Promise.resolve()),
  };
}

export type Applying = ReturnType<typeof useApplyPlan>;
