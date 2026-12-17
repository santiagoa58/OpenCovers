import type { LayoutsView } from "../layouts";
import { localDateTime, toTimestamp } from "../time";
import { sameChanges } from "./layout-changes";
import { layoutName, localTime, readLayouts, refusalOf, type LayoutContext } from "./layout-api";
import { refuse, type On, type Refusal } from "./layout-types";

interface Stretch {
  ok: true;
  /** Now, as the API reads it, which is where a stretch that has begun starts. */
  now: string;
  start: string;
  end: string | null | undefined;
}

/** Where the stretch of the change begins and ends. The API knows how long a day of the restaurant is. */
async function stretchOf({ api }: LayoutContext, view: LayoutsView, when: object): Promise<Stretch | Refusal> {
  const tried = await api.post("/layouts/choices", "dry-run", { expectedVersion: view.version, dryRun: true, layoutId: null, when });
  if (!tried.ok) return refusalOf(tried);
  const known = new Set(view.choices.map((choice) => choice.id));
  const span = (tried.data as LayoutsView).choices.find((choice) => !known.has(choice.id));
  const now = new Date().toISOString();
  const start = span && span.startsAt > now ? span.startsAt : now;
  return { ok: true, now, start, end: span?.endsAt };
}

/** The layouts as they are at a moment, in the restaurant's time. */
function readAt(ctx: LayoutContext, iso: string) {
  const { date, time } = localDateTime(new Date(iso), ctx.timezone);
  return readLayouts(ctx, { date, time });
}

/** The moments inside the stretch at which what is on could change: a choice begins, a schedule starts, the current one ends. */
function momentsWithin(ctx: LayoutContext, view: LayoutsView, on: On, { start, end }: { start: string; end: string }): string[] {
  const days = [localDateTime(new Date(start), ctx.timezone).date, localDateTime(new Date(end), ctx.timezone).date];
  const starts = view.schedules.flatMap((entry) => {
    const at = entry.start;
    return at === null ? [] : days.map((day) => toTimestamp(day, at, ctx.timezone).toISOString());
  });
  const moments = [on.until, ...view.choices.map((choice) => choice.startsAt), ...starts].filter((iso): iso is string => iso !== null && iso > start && iso < end);
  return [...new Set(moments)].sort();
}

/** The reason there is no single layout to start from, when another one takes over during the stretch. */
async function changeWithin(ctx: LayoutContext, view: LayoutsView, on: On, stretch: { start: string; end: string }): Promise<Refusal | undefined> {
  for (const moment of momentsWithin(ctx, view, on, stretch)) {
    const later = await readAt(ctx, moment);
    if (!later.ok) return later;
    if (later.view.on.layoutId === on.layoutId && sameChanges(later.view.on.changes, on.changes)) continue;
    const names = [on, later.view.on].map((each) => layoutName(view, each.layoutId));
    return refuse(
      "layout_changes_meanwhile",
      `The layout changes during that time: ${names[0]} at the start, ${names[1]} from ${localTime(ctx.timezone, moment)}. Name the one to start from in \`layout\`, or propose one of the two stretches and the other after it.`,
    );
  }
  return undefined;
}

/**
 * The layout on during a stretch, as the start of changes made just for it. When another one takes over in between
 * there is no single start, and only the model can ask or tell which is meant.
 */
export async function onDuring(ctx: LayoutContext, view: LayoutsView, when: object): Promise<{ ok: true; on: On } | Refusal> {
  const stretch = await stretchOf(ctx, view, when);
  if (!stretch.ok) return stretch;
  const { now, start, end } = stretch;
  const first = start === now ? { ok: true as const, view } : await readAt(ctx, start);
  if (!first.ok) return first;
  const { on } = first.view;
  // Until someone changes it: it is for whatever the room is now.
  if (!end) return { ok: true, on };
  const changed = await changeWithin(ctx, view, on, { start, end });
  return changed ?? { ok: true, on };
}
