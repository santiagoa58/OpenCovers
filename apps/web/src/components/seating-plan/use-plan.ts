import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, type QueryClient, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTables } from "@/hooks/use-tables";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { t } from "@/i18n";
import { api, ApiError, type PlanApply, type PlanProblem, type Reservation } from "@/lib/api";
import { shiftIso } from "@/lib/date";
import { changedRows, checkRequest, inverseRequest, applyRequest, leftDay, mailedRows, planRows, refOf, type PlanRow } from "@/lib/seating-draft";
import { toast } from "@/lib/toast";
import { errorMessage, isApiError } from "@/lib/error-message";
import { readUrlParam, setUrlParams } from "@/lib/url-state";
import { NO_ENTRY, planKey, useSeatingStore, type SentPlan } from "@/stores/seating-store";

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

/** A party that only needs a table is work to do. Anything else is something that cannot be: two things at once, or a rule. */
export const isWaiting = (problem: PlanProblem) => problem.kind === "no_table" || problem.kind === "not_enough_seats" || problem.kind === "table_unavailable";
export type PlanMark = "waiting" | "conflict";

/** The reservations that could be read. Outside the hook, so the list stays the same one while nothing changes. */
const readOnes = (results: { data?: Reservation }[]): Reservation[] => results.flatMap(({ data }) => (data ? [data] : []));

/** One day's plan as it stands: the draft over the stored day, and what the engine says about it. */
export function usePlan(venueId: string, date: string) {
  const key = planKey(venueId, date);
  const entry = useSeatingStore((state) => state.entries[key]) ?? NO_ENTRY;
  const day = useQuery({
    queryKey: dayKey(venueId, date),
    queryFn: () => readDay(venueId, date),
    staleTime: 0,
    refetchInterval: REFRESH_MS,
  });
  const tables = useTables(venueId);
  const config = useVenueConfig(venueId);
  const nearby = useMemo(() => day.data?.reservations ?? [], [day.data]);
  const turnTimes = config.data?.turnTimes;
  const { plan, seatFirst } = entry;
  const stored = useMemo(() => nearby.filter((row) => row.date === date), [nearby, date]);
  const left = useQueries({
    queries: (day.data ? leftDay(plan, stored) : []).map((id) => ({
      queryKey: ["reservation", venueId, id],
      queryFn: () => api.getReservation(venueId, id),
    })),
    combine: readOnes,
  });
  const rows = useMemo(() => (day.data ? planRows(plan, stored, turnTimes, left) : []), [plan, stored, turnTimes, left, day.data]);

  const ready = Boolean(day.data && tables.data && config.data);
  const body = useMemo(() => JSON.stringify(checkRequest(plan, rows, date, "check", seatFirst)), [plan, rows, date, seatFirst]);
  const asked = useSettled(body, SETTLE_MS);
  const check = useQuery({
    // Asked again whenever the day was read again: a table may have been taken although the plan is the same.
    queryKey: ["seating-check", venueId, date, asked, day.dataUpdatedAt],
    queryFn: ({ signal }) => api.checkSeatingPlan(venueId, JSON.parse(asked), signal),
    enabled: ready,
    placeholderData: keepPreviousData,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 60_000,
  });
  const fresh = ready && asked === body && check.isSuccess && !check.isPlaceholderData;

  const byRef = new Map(rows.map((row) => [row.ref, row]));
  const elsewhere = rows.filter((row) => row.elsewhere !== null);
  // What a colleague changed is said from the day on screen, which also knows what they changed it to.
  const problems = (check.data?.problems ?? []).filter(
    (problem) => problem.kind !== "reservation_changed" && problem.parties.every((party) => byRef.has(refOf(party))),
  );
  const unread = fresh && (check.data?.problems ?? []).some((problem) => problem.kind === "reservation_changed") && elsewhere.length === 0;
  const { refetch } = day;
  useEffect(() => {
    if (unread) void refetch();
  }, [unread, refetch]);

  const marks = new Map<string, PlanMark>();
  for (const problem of problems.filter(isWaiting)) for (const party of problem.parties) marks.set(refOf(party), "waiting");
  for (const problem of problems) if (!isWaiting(problem)) for (const party of problem.parties) marks.set(refOf(party), "conflict");
  for (const row of elsewhere) marks.set(row.ref, "conflict");
  // A floor layout can leave parties without their table that the plan has not touched. They are shown with their ways
  // out, and the rest of the plan can be saved without them.
  const untouched = ({ kind, parties }: PlanProblem) =>
    (kind === "table_unavailable" || kind === "table_too_small") &&
    parties.every((party) => {
      const row = byRef.get(refOf(party));
      return row?.stored && row.changed.length === 0 && !row.pinned;
    });
  const inTheWay = problems.filter((problem) => !untouched(problem));
  const waiting = inTheWay.filter(isWaiting).length;

  const present = rows.filter((row) => row.elsewhere !== "gone");
  return {
    key,
    entry,
    rows,
    nearby,
    tables: tables.data?.tables ?? [],
    turnTimes,
    sendsEmail: Boolean(config.data?.notificationsEnabled && config.data.resendConfigured),
    changed: changedRows(rows),
    problems,
    elsewhere,
    marks,
    /** Parties that need a table, and what cannot be as it is. The plan can be applied when both are 0. */
    waiting,
    conflicts: inTheWay.length - waiting + elsewhere.length,
    /** Parties the plan has not touched that need a new table. They do not keep the plan from being saved. */
    needTable: problems.length - inTheWay.length,
    overbooking: new Map((check.data?.parties ?? []).flatMap((party) => (party.overbooking ? [[refOf(party), party.overbooking] as const] : []))),
    parties: present.length,
    guests: present.reduce((sum, row) => sum + row.partySize, 0),
    /** The engine has answered for the plan exactly as it is on screen. */
    fresh: fresh && !unread,
    checkError: check.isError ? check.error : null,
    recheck: () => void check.refetch(),
    pending: day.isPending || tables.isPending || config.isPending,
    error: (!day.data && day.error) || (!tables.data && tables.error) || (!config.data && config.error) || null,
    reload: () => void Promise.all([day.refetch(), tables.refetch(), config.refetch()]),
    reloading: day.isRefetching || tables.isRefetching || config.isRefetching,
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

/** Make the plan real. The worksheet closes when the engine has taken it, and stays as it is when it has not. */
export function useApplyPlan(venueId: string, date: string, state: PlanState) {
  const queryClient = useQueryClient();
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  // The day as it was when the plan was sent: what Undo goes back to. A plan sent before a reload has none.
  const before = useRef<PlanRow[] | null>(null);
  const { setSent, discard, askUndo } = useSeatingStore.getState();

  async function send(sent: SentPlan) {
    setSending(true);
    setFailure(null);
    try {
      const applied = await api.applySeatingPlan(venueId, sent.body, sent.key);
      const rows = before.current;
      const undo = rows && {
        venueId,
        body: inverseRequest(rows, date, applied),
        emails: mailedRows(rows, state.sendsEmail).map((row) => row.name || row.contact),
      };
      discard(state.key);
      void queryClient.invalidateQueries();
      toast.success(
        t("seating.applied"),
        undo
          ? {
              action: {
                label: t("common.undo"),
                onClick: () => (undo.emails.length ? askUndo(undo) : void undoPlan(queryClient, venueId, undo.body)),
              },
            }
          : undefined,
      );
      // The person may have opened another day while this one was being saved.
      if (readUrlParam("plan") === date) setUrlParams({ plan: null });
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
      before.current = state.rows;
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
