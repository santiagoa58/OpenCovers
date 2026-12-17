import { useQueryClient } from "@tanstack/react-query";
import { useLayoutActions, useLayouts, layoutError } from "@/hooks/use-layouts";
import { useServices } from "@/hooks/use-services";
import { useT } from "@/i18n";
import { api, type Layouts, type Table } from "@/lib/api";
import { longDate, parseIso } from "@/lib/date";

/** The time of a day to ask which layout is on: when the first service opens, so a layout for the evening is the one found. */
function dayTime(services: { openStart: string; days: number[] }[], date: string): string {
  const weekday = parseIso(date).getDay() || 7;
  const opens = services.filter((service) => service.days.includes(weekday)).map((service) => service.openStart);
  return opens.sort()[0] ?? "12:00";
}

/** The layouts, with the one on at that day: asked at the time the first service opens. The plan's room and the change of its tables both read it. */
export function useDayLayouts(venueId: string, date: string) {
  const services = useServices(venueId);
  // Asked once the hours are known, so it is asked once, at the right time.
  const layouts = useLayouts(services.data ? venueId : null, { date, time: dayTime(services.data?.services ?? [], date) });
  return { layouts, services };
}

/** Closed tables of the layout on at that time are the ones a person may want back. */
export function closedOn(view: Layouts | undefined): string[] {
  return view?.on.changes.closed ?? [];
}

/**
 * Changes of the tables for one day of the plan. A change "only on" the day is a choice of the floor layouts: the layout
 * that is on that day, with the change, for that date. The normal room is not touched, so the next day it is as it was.
 */
export function useDayTables(venueId: string, date: string) {
  const t = useT();
  const queryClient = useQueryClient();
  const actions = useLayoutActions(venueId);
  const { layouts, services } = useDayLayouts(venueId, date);
  const at = { date, time: dayTime(services.data?.services ?? [], date) };

  /** What a layout choice for the day says it did, and what is left of the change: a sentence if it failed. */
  async function chooseForDay(next: (view: Layouts) => { changes: Layouts["on"]["changes"]; extraTables?: Table[] }, said: string): Promise<string | null> {
    try {
      const view = await api.getLayouts(venueId, at);
      const { changes, extraTables } = next(view);
      const result = await actions.choose({ expectedVersion: view.version, layoutId: view.on.layoutId, changes, extraTables, when: { date } }, () => said);
      await queryClient.invalidateQueries({ queryKey: ["tables", venueId] });
      return "failure" in result ? result.failure : null;
    } catch (error) {
      return layoutError(error, t("layouts.error.save"));
    }
  }

  const addOnDate = (added: Table[]) =>
    chooseForDay(
      ({ on }) => ({ changes: { ...on.changes, extra: [...on.changes.extra, ...added.map((table) => table.id)] }, extraTables: added }),
      t("seating.tables.addedOnDate", { count: added.length, date: longDate(date) }),
    );

  const reopenOnDate = (id: string, name: string) =>
    chooseForDay(({ on }) => ({ changes: { ...on.changes, closed: on.changes.closed.filter((closed) => closed !== id) } }), t("seating.tables.reopenedOnDate", { name, date: longDate(date) }));

  /** The layout stops closing the table on every day it is on. Only when the layout on that day is a kept one, with no changes of its own. */
  async function reopenInLayout(id: string, name: string): Promise<string | null> {
    try {
      const view = await api.getLayouts(venueId, at);
      const layoutId = view.on.layoutId;
      const change = (changes: Layouts["on"]["changes"]) => ({ ...changes, closed: changes.closed.filter((closed) => closed !== id) });
      const kept = view.layouts.map((layout) => (layout.id === layoutId ? { ...layout, changes: change(layout.changes) } : layout));
      const result = await actions.save({ expectedVersion: view.version, layouts: kept, schedules: view.schedules, extraTables: view.extraTables }, () => t("seating.tables.reopenedKept", { name }));
      await queryClient.invalidateQueries({ queryKey: ["tables", venueId] });
      return "failure" in result ? result.failure : null;
    } catch (error) {
      return layoutError(error, t("layouts.error.save"));
    }
  }

  const on = layouts.data?.on;
  return {
    addOnDate,
    reopenOnDate,
    reopenInLayout,
    closed: closedOn(layouts.data),
    /** A kept layout is on that day, so the table can be opened in it for good. */
    layoutName: on && !on.changed && on.layoutId !== null ? (layouts.data?.layouts.find((layout) => layout.id === on.layoutId)?.name ?? null) : null,
    pending: actions.pending,
  };
}

export type DayTables = ReturnType<typeof useDayTables>;
