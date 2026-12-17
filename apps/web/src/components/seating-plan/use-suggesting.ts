import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { checkRequest, type Plan } from "@/lib/seating-draft";
import { readSuggestion, type Suggestion } from "./read-suggestion";
import type { PlanState } from "./use-plan";

/** The edit after which tables were asked for: its step, so one Undo takes both back, and the visits it set, if it did. */
export interface SeatAfter {
  step?: string;
  visits?: number;
}

/** What a suggestion the app put in the plan by itself did, and the visits the edit before it set. */
export type Done = Suggestion & { visits?: number };

/**
 * Asking the engine for tables, and the answer until it is used or dismissed. `auto`: asked by the app itself after a
 * list was added, so it is put in the plan at once and told in one line, with no dialog to confirm.
 */
export function useSuggesting(venueId: string, date: string, state: PlanState) {
  const [suggestion, setSuggestion] = useState<({ plan: Plan; read: Suggestion; auto: boolean } & SeatAfter) | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [outdated, setOutdated] = useState(false);
  // Asked for after an edit: the step of the edit, so the tables it brings are taken back with it by one Undo.
  const [wanted, setWanted] = useState<SeatAfter | null>(null);
  /** What the last suggestion the app put in the plan by itself did, for the line that tells it. */
  const [done, setDone] = useState<Done | null>(null);
  const { entry, rows } = state;

  async function suggest(auto = false, after: SeatAfter = {}) {
    setSuggesting(true);
    setError(null);
    setOutdated(false);
    try {
      const answer = await api.checkSeatingPlan(venueId, checkRequest(entry.plan, rows, date, "suggest", entry.seatFirst));
      setSuggestion({ plan: entry.plan, read: readSuggestion(answer, rows), auto, ...after });
    } catch (failure) {
      setError(failure);
    } finally {
      setSuggesting(false);
    }
  }

  // Asked for with the plan as it is once the edit that asked is in it.
  useEffect(() => {
    if (!wanted || state.pending) return;
    setWanted(null);
    void suggest(true, wanted);
  });

  return {
    suggestion,
    done,
    setDone,
    suggesting: suggesting || wanted !== null,
    error,
    outdated,
    suggest: () => suggest(false),
    /** Tables for the plan as soon as the edit just made is in it, as part of that edit's step when it has one. */
    suggestNext: (after: SeatAfter = {}) => setWanted(after),
    dismiss: () => setSuggestion(null),
    markOutdated: () => setOutdated(true),
    /** An edit makes what was said about the plan before it stale. */
    clear: () => {
      setError(null);
      setOutdated(false);
      setDone(null);
    },
  };
}

export type Suggesting = ReturnType<typeof useSuggesting>;
