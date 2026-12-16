import { useState } from "react";
import { api } from "@/lib/api";
import { checkRequest, type Plan } from "@/lib/seating-draft";
import { readSuggestion, type Suggestion } from "./read-suggestion";
import type { PlanState } from "./use-plan";

/** Asking the engine for tables, and the answer until it is used or dismissed. */
export function useSuggesting(venueId: string, date: string, state: PlanState) {
  const [suggestion, setSuggestion] = useState<{ plan: Plan; read: Suggestion } | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [outdated, setOutdated] = useState(false);
  const { entry, rows } = state;

  async function suggest() {
    setSuggesting(true);
    setError(null);
    setOutdated(false);
    try {
      const answer = await api.checkSeatingPlan(venueId, checkRequest(entry.plan, rows, date, "suggest", entry.seatFirst));
      setSuggestion({ plan: entry.plan, read: readSuggestion(answer, rows) });
    } catch (failure) {
      setError(failure);
    } finally {
      setSuggesting(false);
    }
  }

  return {
    suggestion,
    suggesting,
    error,
    outdated,
    suggest,
    dismiss: () => setSuggestion(null),
    markOutdated: () => setOutdated(true),
    /** An edit makes what was said about the plan before it stale. */
    clear: () => {
      setError(null);
      setOutdated(false);
    },
  };
}

export type Suggesting = ReturnType<typeof useSuggesting>;
