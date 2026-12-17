import { useState } from "react";
import { useLayoutActions } from "@/hooks/use-layouts";
import { useT } from "@/i18n";
import type { FloorLayout, LayoutChoice, Layouts, LayoutSchedule } from "@/lib/api";
import { layoutName, plannedText } from "@/lib/layout-words";
import { extrasInUse } from "@/lib/layouts";
import type { LayoutEdit } from "./layout-edit";

/** What can change about the saved layouts of a restaurant: the layouts and their schedules. */
type Change = Partial<Pick<Layouts, "layouts" | "schedules">>;

/** Whether a layout is on now, or planned, or has a schedule: deleting it then changes what the floor does. */
export const comesOn = (current: Layouts, { id }: FloorLayout) =>
  current.on.layoutId === id || [...current.schedules, ...current.choices].some((entry) => entry.layoutId === id);

/** The layouts in Settings: what is open in a dialog, and saving, deleting and ordering them. */
export function useLayoutList(venueId: string) {
  const t = useT();
  const actions = useLayoutActions(venueId);
  const [edit, setEdit] = useState<LayoutEdit | null>(null);
  const [scheduling, setScheduling] = useState<{ layout: FloorLayout; schedule: LayoutSchedule | null } | null>(null);
  const [deleting, setDeleting] = useState<FloorLayout | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  async function save(current: Layouts, change: Change, said: string) {
    setFailure(null);
    const next = { layouts: current.layouts, schedules: current.schedules, ...change };
    const extraTables = extrasInUse({ layouts: next.layouts, choices: current.choices }, current.extraTables);
    const result = await actions.save({ expectedVersion: current.version, ...next, extraTables }, () => said);
    if ("failure" in result) setFailure(result.failure);
  }

  async function remove(current: Layouts, layout: FloorLayout) {
    await save(
      current,
      { layouts: current.layouts.filter((other) => other.id !== layout.id), schedules: current.schedules.filter((schedule) => schedule.layoutId !== layout.id) },
      t("layouts.list.deleted", { name: layout.name }),
    );
    setDeleting(null);
  }

  function shift(current: Layouts, from: number, to: number) {
    const schedules = [...current.schedules];
    schedules.splice(to, 0, ...schedules.splice(from, 1));
    void save(current, { schedules }, t("layouts.list.ordered"));
  }

  /** Takes back a choice planned for later. */
  async function drop(current: Layouts, choice: LayoutChoice) {
    setFailure(null);
    const said = t("layouts.said.plannedGone", { name: layoutName(current, choice.layoutId, Boolean(choice.changes)), date: plannedText(choice) });
    const result = await actions.drop(choice.id, current.version, () => said);
    if ("failure" in result) setFailure(result.failure);
  }

  return { pending: actions.pending, edit, setEdit, scheduling, setScheduling, deleting, setDeleting, failure, remove, shift, drop };
}

export type LayoutListState = ReturnType<typeof useLayoutList>;
