import { useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { useLayouts } from "@/hooks/use-layouts";
import { patchParty, type PartyPatch, type Plan, type PlanRow } from "@/lib/seating-draft";
import { useSeatingStore } from "@/stores/seating-store";
import type { Applying, PlanState } from "./use-plan";
import type { Suggesting } from "./use-suggesting";

/** Changing the plan: every change is a step that Undo takes back, and it clears what was said about the plan before. */
export function usePlanEdits(venueId: string, date: string, state: PlanState, applying: Applying, suggesting: Suggesting) {
  const layouts = useLayouts(venueId);
  const { key, rows } = state;
  const latestRows = useRef(rows);
  useEffect(() => {
    latestRows.current = rows;
  }, [rows]);
  const statusRef = useRef<HTMLParagraphElement>(null);

  const change = (make: (plan: Plan) => Plan, step?: string) => {
    applying.clearFailure();
    suggesting.clear();
    useSeatingStore.getState().edit(key, make, step);
  };
  // A table that was taken off the floor plan meanwhile leaves the party with the next table it is given.
  const known = (ids: string[]) => ids.filter((id) => state.tables.some((table) => table.id === id));
  const patch = (row: PlanRow, value: PartyPatch) =>
    change(
      (plan) => patchParty(plan, row, value.tables ? { ...value, tables: known(value.tables) } : value),
      // A number is typed digit by digit, and is one thing to undo.
      value.partySize === undefined ? undefined : `guests:${row.ref}`,
    );

  /** Settle something under a party. The button that did it goes, so the focus stays with the party, or with what is left. */
  function settle(party: PlanRow, make: (plan: Plan) => Plan) {
    change(make);
    setTimeout(() => (document.getElementById(`plan-party-${party.ref}`) ?? statusRef.current)?.focus({ preventScroll: true }), 0);
  }

  /** Drop a party on another table. Tables that the floor layout joins at its time are left and taken together. */
  async function move(dropped: PlanRow, from: string, to: string) {
    const some = layouts.data && [...layouts.data.layouts, ...layouts.data.choices].some((one) => one.changes?.joins.length);
    const joins = some ? await api.getLayouts(venueId, { date, time: dropped.time }).then((view) => view.on.changes.joins, () => []) : [];
    const together = (id: string) => joins.find((join) => join.tables.includes(id))?.tables ?? [id];
    // Another move may have been made while this one was looked up, and it stays.
    const party = latestRows.current.find((row) => row.ref === dropped.ref);
    if (!party) return;
    const left = together(from);
    const taken = to ? together(to) : [];
    const tables = [...party.tables.filter((id) => !left.includes(id) && !taken.includes(id)), ...taken];
    patch(party, { tables, pinned: tables.length > 0 });
  }

  /** A change after which the plan looks for tables again: the change and the tables it brings are one step to undo. */
  const changeAndSeat = (make: (plan: Plan) => Plan, visits?: number) => {
    const step = `seat:${crypto.randomUUID()}`;
    change(make, step);
    suggesting.suggestNext({ step, visits });
  };

  return { change, changeAndSeat, patch, settle, move, statusRef };
}

export type PlanEdits = ReturnType<typeof usePlanEdits>;
