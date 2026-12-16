import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { checkRequest, type Plan } from "@/lib/seating-draft";
import { readSuggestion, type Suggestion } from "./read-suggestion";
import type { PlanState } from "./use-plan";

/**
 * Asking the engine for tables, and the answer until it is used or dismissed. `auto`: asked by the app itself after a
 * list was added, so it is put in the plan at once and told in one line, with no dialog to confirm.
 */
export function useSuggesting(venueId: string, date: string, state: PlanState) {
  const [suggestion, setSuggestion] = useState<{ plan: Plan; read: Suggestion; auto: boolean } | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [outdated, setOutdated] = useState(false);
  const [wanted, setWanted] = useState(false);
  /** What the last suggestion the app put in the plan by itself did, for the line that tells it. */
  const [done, setDone] = useState<Suggestion | null>(null);
  const { entry, rows } = state;

  async function suggest(auto = false) {
    setSuggesting(true);
    setError(null);
    setOutdated(false);
    try {
      const answer = await api.checkSeatingPlan(venueId, checkRequest(entry.plan, rows, date, "suggest", entry.seatFirst));
      setSuggestion({ plan: entry.plan, read: readSuggestion(answer, rows), auto });
    } catch (failure) {
      setError(failure);
    } finally {
      setSuggesting(false);
    }
  }

  // Asked for with the plan as it is once the edit that asked is in it.
  useEffect(() => {
    if (!wanted || state.pending) return;
    setWanted(false);
    void suggest(true);
  });

  return {
    suggestion,
    done,
    setDone,
    suggesting: suggesting || wanted,
    error,
    outdated,
    suggest: () => suggest(false),
    /** Tables for the plan as soon as the edit just made is in it. */
    suggestNext: () => setWanted(true),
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
