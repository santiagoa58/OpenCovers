import { useRef } from "react";
import { useServices } from "@/hooks/use-services";
import { useT } from "@/i18n";
import type { PlanRow } from "@/lib/seating-draft";
import { useTimeDisplay } from "@/lib/time-format";
import { planGroups, problemsByParty } from "./plan-groups";
import { useApplyPlan, usePlan } from "./use-plan";
import { usePlanEdits } from "./use-plan-edits";
import { usePlanView, type PlanView } from "./use-plan-view";
import { useSuggesting } from "./use-suggesting";
import { planWords } from "./words";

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

/** Everything the worksheet of one day shows and does, so each part of the screen can take what it needs from one place. */
export function usePlanScreen(venueId: string, date: string) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const state = usePlan(venueId, date);
  const applying = useApplyPlan(venueId, date, state);
  const view = usePlanView();
  const suggesting = useSuggesting(venueId, date, state);
  const edits = usePlanEdits(venueId, date, state, applying, suggesting);
  const services = useServices(venueId);
  const { rows, entry, problems, waiting, conflicts } = state;
  const told = problemsByParty(problems);
  const toSettle = rows.filter((row) => row.elsewhere !== null || told.has(row.ref));
  const showNext = useShowNext(rows, toSettle, view);
  // A plan whose answer never came is settled first: another edit would be an edit of nobody knows what.
  const locked = entry.sent !== null;
  return {
    ...{ venueId, date, state, applying, view, suggesting, edits, told, toSettle, showNext, locked },
    words: planWords(rows, state.tables, t, displayTime),
    ...planGroups(rows, services.data?.services ?? [], date, view.service),
    unknown: locked && !applying.sending,
    /** Parties with something to settle before the plan can be saved: each counts once, however many problems it has. */
    left: waiting + conflicts > 0 ? Math.max(1, toSettle.length) : 0,
  };
}

export type PlanScreen = ReturnType<typeof usePlanScreen>;
