import { type FormEvent, useState } from "react";
import { focusFirstError } from "@/lib/focus-first-error";
import { useLayoutActions } from "@/hooks/use-layouts";
import { useT, type Translate } from "@/i18n";
import type { FloorLayout, Layouts, LayoutSchedule } from "@/lib/api";
import { layoutName, scheduleText } from "@/lib/layout-words";
import { schedulesMeet } from "@/lib/layouts";
import { ALL_WEEKDAYS } from "@/lib/weekdays";

/** The names of the schedules of other layouts that the new one meets, said as a list. */
function metText(made: LayoutSchedule, others: LayoutSchedule[], layout: FloorLayout, view: Layouts, t: Translate): string {
  return others
    .filter((other) => other.layoutId !== layout.id && schedulesMeet(made, other))
    .map((other) => t("layouts.schedule.entry", { name: layoutName(view, other.layoutId), when: scheduleText(other) }))
    .join(", ");
}

/** What the form says about the schedule: the schedule as it would be saved, where it stands among the others, and what is wrong. */
function readSchedule(form: LayoutSchedule, view: Layouts, layout: FloorLayout) {
  // One date has one day of the week, so the days picked before say nothing about it.
  const oneDate = form.from !== null && form.from === form.until;
  const made = oneDate ? { ...form, days: ALL_WEEKDAYS } : form;
  const part = (current: Layouts) => current.schedules.find((other) => other.id === form.id);
  // A new one goes first, so what was just asked for is what happens.
  const withMade = (current: Layouts) =>
    part(current) ? current.schedules.map((other) => (other.id === form.id ? made : other)) : [made, ...current.schedules];
  const schedules = withMade(view);
  const noDays = !oneDate && form.days.length === 0;
  const badDates = form.from !== null && form.until !== null && form.from > form.until;
  const sameHours = form.start !== null && form.start === form.end;
  const gone = !view.layouts.some((other) => other.id === layout.id);
  return {
    ...{ oneDate, made, part, withMade, schedules, noDays, badDates, sameHours, gone },
    place: schedules.indexOf(made),
    problem: noDays || badDates || sameHours || gone,
    body: { expectedVersion: view.version, layouts: view.layouts, extraTables: view.extraTables, schedules },
  };
}

/** The schedule being made or changed, what it meets, what is wrong with it, and saving or removing it. */
export function useScheduleForm(venueId: string, view: Layouts, layout: FloorLayout, schedule: LayoutSchedule | null, onClose: () => void) {
  const t = useT();
  const actions = useLayoutActions(venueId);
  const [form, setForm] = useState<LayoutSchedule>(
    () => schedule ?? { id: crypto.randomUUID(), layoutId: layout.id, from: null, until: null, days: ALL_WEEKDAYS, start: null, end: null },
  );
  const [seen, setSeen] = useState(view);
  const [failure, setFailure] = useState<string | null>(null);
  const read = readSchedule(form, view, layout);
  const { made, part, withMade, schedules, place } = read;
  const keep = (next: (current: Layouts) => LayoutSchedule[]) => ({
    seen,
    view,
    part,
    make: (current: Layouts) => ({ layouts: current.layouts, extraTables: current.extraTables, schedules: next(current) }),
  });

  function finish(result: Awaited<ReturnType<typeof actions.saveEdit>>) {
    if (!("failure" in result)) return onClose();
    setFailure(result.failure);
    if (result.theirs) setSeen(result.theirs);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (read.problem) return focusFirstError(event.currentTarget as HTMLElement);
    finish(await actions.saveEdit(keep(withMade), () => t("layouts.schedule.saved", { name: layout.name, when: scheduleText(made) })));
  }

  async function remove() {
    const others = (current: Layouts) => current.schedules.filter((other) => other.id !== form.id);
    finish(await actions.saveEdit(keep(others), () => t("layouts.schedule.removed", { name: layout.name })));
  }

  return {
    ...read,
    ...{ form, failure, submit, remove, pending: actions.pending },
    set: (next: Partial<LayoutSchedule>) => {
      setForm({ ...form, ...next });
      setFailure(null);
    },
    /** Schedules of other layouts that come first and win, and those that come after and lose. */
    stronger: metText(made, schedules.slice(0, place), layout, view, t),
    weaker: metText(made, schedules.slice(place + 1), layout, view, t),
  };
}

export type ScheduleFormState = ReturnType<typeof useScheduleForm>;
