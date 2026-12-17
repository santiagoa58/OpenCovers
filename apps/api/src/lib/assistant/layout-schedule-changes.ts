import type { z } from "zod";
import type { LayoutSchedule } from "../layout-room";
import { quoted } from "./layout-changes";
import type { scheduleInput } from "./layout-inputs";
import { refuse, type Refusal } from "./layout-types";
import { tableCode } from "./setup-helpers";

const sameSchedule = (a: Omit<LayoutSchedule, "id">, b: Omit<LayoutSchedule, "id">) =>
  a.from === b.from && a.until === b.until && a.start === b.start && a.end === b.end && [...a.days].sort().join() === b.days.join();

/** The schedule as the person described it, with the defaults: every day, no first or last day, the whole day. */
function wantedSchedule(layoutId: string, { from, until, weekdays, start, end }: Omit<z.infer<typeof scheduleInput>, "id" | "first">) {
  return {
    layoutId,
    from: from ?? null,
    until: until ?? null,
    days: [...new Set(weekdays ?? [1, 2, 3, 4, 5, 6, 7])].sort(),
    start: start ?? null,
    end: end ?? null,
  };
}

/** The schedules in their order with this layout's own replaced by `asked`. A new one goes on top, as in the app. */
export function withSchedules(all: LayoutSchedule[], layoutId: string, asked: z.infer<typeof scheduleInput>[]): { ok: true; schedules: LayoutSchedule[] } | Refusal {
  const own = all.filter((entry) => entry.layoutId === layoutId);
  const top: LayoutSchedule[] = [];
  const inPlace = new Map<string, LayoutSchedule>();
  for (const { id, first, ...when } of asked) {
    const wanted = wantedSchedule(layoutId, when);
    const current = own.find((entry) => (id === undefined ? sameSchedule(entry, wanted) : entry.id === id));
    if (id !== undefined && !current) return refuse("schedule_not_found", `This layout has no schedule ${quoted([id])}. Take the ids from getLayouts, and leave the id out for a new one.`);
    const taken = [...all, ...top].map((entry) => entry.id);
    const entry = { id: current?.id ?? tableCode(`${layoutId} schedule`, taken), ...wanted };
    if (current && !first) inPlace.set(entry.id, entry);
    else top.push(entry);
  }
  const rest = all.flatMap((entry) => (entry.layoutId !== layoutId ? [entry] : (inPlace.get(entry.id) ?? [])));
  return { ok: true, schedules: [...top, ...rest] };
}
