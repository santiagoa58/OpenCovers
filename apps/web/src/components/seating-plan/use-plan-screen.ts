import { useEffect, useRef } from "react";
import { useServices } from "@/hooks/use-services";
import { useT } from "@/i18n";
import type { PlanRow } from "@/lib/seating-draft";
import { useTimeDisplay } from "@/lib/time-format";
import { useAssistantStore } from "@/stores/assistant-store";
import { planGroups, problemsByParty } from "./plan-groups";
import type { PlanMark } from "./plan-problems";
import { useApplyPlan, usePlan } from "./use-plan";
import { usePlanEdits } from "./use-plan-edits";
import { usePlanMoment } from "./use-plan-moment";
import { usePlanView, type PlanView } from "./use-plan-view";
import { useSuggesting, type Suggesting } from "./use-suggesting";
import { planWords } from "./words";

/**
 * Whether a party keeps the plan from being saved: a problem, a change by a colleague, or tables it cannot have that
 * the plan gave it. One that only waits for a table does not, and neither does one the plan never touched.
 */
function blocks(row: PlanRow, mark: PlanMark | undefined): boolean {
  if (row.elsewhere !== null || mark === "conflict") return true;
  const touched = !row.stored || row.changed.length > 0 || row.pinned;
  return mark === "waiting" && row.tables.length > 0 && touched;
}

/** Take the person to the next party with something to settle after the one shown last, and round again from the top. */
function useShowNext(rows: PlanRow[], toSettle: PlanRow[], view: PlanView) {
  const shownRef = useRef<string | null>(null);
  return function showNext() {
    const last = rows.findIndex((row) => row.ref === shownRef.current);
    const next = toSettle.find((row) => rows.indexOf(row) > last) ?? toSettle[0];
    if (!next) return;
    shownRef.current = next.ref;
    view.showAll();
    // After the row is on the page.
    setTimeout(() => {
      const element = document.getElementById(`plan-party-${next.ref}`);
      element?.scrollIntoView({ block: "center", behavior: "smooth" });
      element?.focus({ preventScroll: true });
    }, 0);
  };
}

/**
 * When the assistant changes the tables, the layouts or the visits, the plan looks for tables again, the way it does
 * after a list is added: the parties the person placed by hand keep their tables.
 */
function useSuggestAfterSeatingChange(state: ReturnType<typeof usePlan>, suggesting: Suggesting) {
  const changes = useAssistantStore((store) => store.seatingChanges);
  const seen = useRef(changes);
  const ready = state.rows.length > 0 && state.entry.sent === null;
  useEffect(() => {
    if (changes === seen.current) return;
    // TODO(assistant): the change is marked seen before `ready` is checked. A tables, layouts or visits change by
    // the assistant while the plan is loading, empty or waiting on an unknown save is never followed by a search, so
    // parties keep waiting for tables the change made possible. Keep the change unseen until the plan is ready.
    seen.current = changes;
    if (ready) suggesting.suggestNext();
  }, [changes, ready, suggesting]);
}

/** Everything the worksheet of one day shows and does, so each part of the screen can take what it needs from one place. */
export function usePlanScreen(venueId: string, date: string) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const state = usePlan(venueId, date);
  const applying = useApplyPlan(venueId, date, state);
  const view = usePlanView();
  const suggesting = useSuggesting(venueId, date, state);
  useSuggestAfterSeatingChange(state, suggesting);
  const edits = usePlanEdits(venueId, date, state, applying, suggesting);
  const services = useServices(venueId);
  const { rows, entry, problems, conflicts, marks } = state;
  const told = problemsByParty(problems);
  const toSettle = rows.filter((row) => row.elsewhere !== null || told.has(row.ref));
  const showNext = useShowNext(rows, toSettle, view);
  // A plan whose answer never came is settled first: another edit would be an edit of nobody knows what.
  const locked = entry.sent !== null;
  const groups = planGroups(rows, services.data?.services ?? [], date, view.service);
  const moment = usePlanMoment(venueId, groups.inView, { tables: state.dayTables, roomAt: state.roomAt }, view);
  return {
    ...{ venueId, date, state, applying, view, suggesting, edits, told, toSettle, showNext, locked, moment },
    words: planWords(rows, state.tables, t, displayTime),
    ...groups,
    unknown: locked && !applying.sending,
    /**
     * Parties with something to settle before the plan can be saved: each counts once, however many problems it has.
     * A party that only waits for a table is not one of them: it is saved without a table, to be seated later.
     */
    left: Math.max(toSettle.filter((row) => blocks(row, marks.get(row.ref))).length, conflicts > 0 ? 1 : 0),
    /** Parties the plan saves without a table, as it stands. */
    withoutTable: rows.filter((row) => marks.get(row.ref) === "waiting" && row.tables.length === 0).length,
  };
}

export type PlanScreen = ReturnType<typeof usePlanScreen>;
