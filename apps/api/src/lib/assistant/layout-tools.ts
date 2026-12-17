import { tool } from "ai";
import { z } from "zod";
import { NO_CHANGES, tidyChanges, type LayoutChanges, type LayoutSchedule } from "../layout-room";
import type { LayoutsView } from "../layouts";
import { isCalendarDate, localDateTime, toTimestamp } from "../time";
import { freePlace, tableCode } from "./setup-tools";
import type { VenueAnswer, VenueApi } from "./tools";
import { list, record } from "./views";

/**
 * Floor layouts for the assistant (ADR-0032): one tool that reads them and four that propose a change. A proposal is
 * worked out and tried with the API's own dry run before the person sees it, so what cannot be done goes back to the
 * model as a reason it can act on and never becomes a card. It names the version it was made against, so it is applied
 * to those layouts or not at all.
 */

type ExtraTable = LayoutsView["extraTables"][number];
type TableRow = ExtraTable & { layoutOnly: boolean };
type On = LayoutsView["on"];

const date = z.string().refine(isCalendarDate, "Not a calendar date, YYYY-MM-DD").describe("YYYY-MM-DD, in the restaurant's time zone");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe("24-hour HH:MM");
const tableRef = z.string().min(1).max(100);
const tableRefs = z.array(tableRef).min(1);
const seats = z.number().int().min(1);
const version = z.number().int().min(0).describe("`version` of the latest getLayouts. The change is refused when the layouts changed after it");
const layoutRef = z.string().min(1).max(100);

const tableChanges = {
  close: tableRefs.optional().describe("Tables that cannot be used. An extra table is taken out of the room"),
  open: tableRefs.optional().describe("Closed tables to use again, or existing extra tables to put out"),
  join: z
    .array(z.object({ tables: z.array(tableRef).min(2), seats: seats.optional().describe("Seats of the joined table. Default: the sum") }))
    .min(1)
    .optional()
    .describe("Tables pushed together into one"),
  separate: tableRefs.optional().describe("Joined tables to use on their own again: naming one takes its join apart"),
  add: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(100),
        seats,
        zone: z.string().trim().max(100).optional().describe("Area of the restaurant"),
        shape: z.enum(["round", "oval", "square", "rectangle", "long"]).optional(),
        x: z.number().int().optional().describe("Place on the floor plan, as in listTables. Default: a free place"),
        y: z.number().int().optional(),
      }),
    )
    .min(1)
    .optional()
    .describe("Extra tables that the normal floor plan does not have"),
  move: z
    .array(z.object({ table: tableRef, x: z.number().int(), y: z.number().int(), rotation: z.number().int().optional().describe("Degrees") }))
    .min(1)
    .optional()
    .describe("Tables that stand somewhere else on the floor plan, by the x and y of listTables"),
};
type TableChanges = z.infer<z.ZodObject<typeof tableChanges>>;
const changesTables = (input: TableChanges) => (Object.keys(tableChanges) as (keyof TableChanges)[]).some((key) => input[key] !== undefined);

const TABLES_BY = "Name tables by id or exact name. For a whole area, name each of its tables.";
const APPROVED = "The person approves it in the app before it is applied.";

const switchInput = z
  .object({
    version,
    layout: layoutRef
      .optional()
      .describe('Id or name of the layout to use, or "normal" for the normal floor plan. Left out, the table changes are made to whatever is on at that time'),
    ...tableChanges,
    until: z
      .union([z.literal("today"), z.literal("changed"), time])
      .optional()
      .describe('For a change that starts now: "today" is the rest of today and the default, "changed" is until someone changes it, or a time. A time that has passed is tomorrow\'s'),
    date: date.optional().describe("For a change that starts another day, or later today: its date. Left out, the change starts now"),
    from: time.optional().describe("With `date`: the hour it starts. Without `from` and `to` it is the whole day"),
    to: time.optional().describe("With `date`: the hour it ends. At or before `from`, it is the next day's"),
  })
  .refine((input) => input.layout !== undefined || changesTables(input), "Name a layout, or say what changes about the tables")
  .refine((input) => (input.from === undefined) === (input.to === undefined), "Send both `from` and `to`, or neither")
  .refine((input) => input.from === undefined || input.from !== input.to, "`from` and `to` are the same time")
  .refine((input) => input.date !== undefined || input.from === undefined, "`from` and `to` need a `date`")
  .refine((input) => input.date === undefined || input.until === undefined, "`until` is for a change that starts now. With a `date`, use `from` and `to`");

const scheduleInput = z
  .object({
    id: z.string().min(1).max(100).optional().describe("From getLayouts, to keep or change that one"),
    from: date.optional().describe("First day. Left out: no first day"),
    until: date.optional().describe("Last day, inclusive. Left out: no last day"),
    weekdays: z.array(z.number().int().min(1).max(7)).min(1).optional().describe("1 Monday to 7 Sunday. Default: every day"),
    start: time.optional().describe("Left out with `end`: whole days"),
    end: time.optional().describe("At or before `start`, it is the next day's"),
    first: z.boolean().optional().describe("Put it above every other schedule. A new one always is"),
  })
  .refine(({ from, until }) => !from || !until || from <= until, "`from` is after `until`")
  .refine(({ start, end }) => (start === undefined) === (end === undefined), "Send both `start` and `end`, or neither")
  .refine(({ start, end }) => start === undefined || start !== end, "`start` and `end` are the same time");

const saveInput = z
  .object({
    version,
    layout: layoutRef.optional().describe("Id or name of the layout to change. Leave it out to create one"),
    name: z.string().trim().min(1).max(100).optional().describe("Name of the new layout, or a new name for an existing one"),
    ...tableChanges,
    schedules: z
      .array(scheduleInput)
      .optional()
      .describe("When this layout is on by itself. Replaces all its schedules, so send the ones to keep too. An empty list: never by itself. Left out: no change"),
  })
  .refine((input) => input.layout !== undefined || input.name !== undefined, "A new layout needs a name")
  .refine((input) => input.name !== undefined || input.schedules !== undefined || changesTables(input), "Send at least one thing to change");

const removeInput = z.object({ version, layout: layoutRef.describe("Id or name of the layout to delete") });

const takeBackInput = z.object({
  version,
  what: z
    .enum(["end_current", "drop_planned", "undo_last_change"])
    .describe("end_current: end what someone chose that is on now. drop_planned: drop something planned for later. undo_last_change: put back what the last change of the layouts replaced"),
  plannedId: z.string().min(1).max(100).optional().describe("For drop_planned: its id, from getLayouts"),
});

const inputs = { switchLayout: switchInput, saveLayout: saveInput, removeLayout: removeInput, takeBackLayout: takeBackInput };
export type LayoutToolName = keyof typeof inputs;
export const LAYOUT_WRITE_TOOLS = Object.keys(inputs) as LayoutToolName[];

/** Which part of the view the change is about, for the card. */
export interface LayoutSubject {
  kind: "now" | "planned" | "saved" | "removed" | "ended" | "dropped" | "undone";
  layoutId?: string;
  choiceId?: string;
}
interface Refusal {
  ok: false;
  code: string;
  /** For the model: why, and what to do about it. The app has its own words for the codes. */
  message: string;
  details?: unknown;
}
interface Proposed {
  ok: true;
  subject: LayoutSubject;
  was: LayoutsView;
  view: LayoutsView;
}
export type LayoutProposal = Proposed | Refusal;
interface Request {
  method: "put" | "post" | "delete";
  path: string;
  body: Record<string, unknown>;
}
interface Plan {
  ok: true;
  request: Request;
  subject: LayoutSubject;
}

const refuse = (code: string, message: string, details?: unknown): Refusal => ({ ok: false, code, message, details });
/** There is nothing to do: the layouts are already as this would leave them. */
const NOTHING_CHANGES = "nothing_changes";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const find = <T extends { id: string; name: string }>(rows: T[], ref: string) => rows.find((row) => row.id === ref) ?? rows.find((row) => same(row.name, ref));
const without = (from: string[], gone: string[]) => from.filter((id) => !gone.includes(id));
const quoted = (names: string[]) => names.map((name) => JSON.stringify(name)).join(", ");

/** Changes in one order, so that two of them can be compared. */
const inOrder = ({ closed, extra, joins, moved }: LayoutChanges): LayoutChanges => ({
  closed: [...new Set(closed)].sort(),
  extra: [...new Set(extra)].sort(),
  joins: joins.map((join) => ({ tables: [...join.tables].sort(), seats: join.seats })).sort((a, b) => a.tables[0].localeCompare(b.tables[0])),
  moved: moved.map(({ id, x, y, rotation }) => ({ id, x, y, rotation })).sort((a, b) => a.id.localeCompare(b.id)),
});
const sameChanges = (a: LayoutChanges, b: LayoutChanges) => JSON.stringify(inOrder(a)) === JSON.stringify(inOrder(b));

/** Everything a person could tell two views apart by. Who chose something, and since when it is on, is not. */
function contentOf({ layouts, schedules, extraTables, choices }: LayoutsView): string {
  const now = new Date().toISOString();
  const chosen = choices.map(({ layoutId, changes, startsAt, endsAt }) =>
    JSON.stringify([layoutId, changes && inOrder(changes), startsAt > now ? startsAt : null, endsAt]),
  );
  return JSON.stringify([
    layouts.map(({ id, name, changes }) => [id, name, inOrder(changes)]),
    schedules.map(({ id, layoutId, from, until, days, start, end }) => [id, layoutId, from, until, [...days].sort(), start, end]),
    extraTables.map(({ id, name, seats, zone, shape, posX, posY, rotation }) => [id, name, seats, zone, shape, posX, posY, rotation]),
    [...new Set(chosen)].sort(),
  ]);
}

/** `base` with what the person asked to change, and the extra tables that are new or different with it. */
function withTables(base: LayoutChanges, asked: TableChanges, tables: TableRow[]): { ok: true; changes: LayoutChanges; extraTables: ExtraTable[] } | Refusal {
  const added: ExtraTable[] = [];
  for (const { name, seats: wanted, zone, shape, x, y } of asked.add ?? []) {
    if (find(added, name)) return refuse("table_name_taken", `Two extra tables are named ${quoted([name])}. Give each its own name.`);
    const twin = find(tables, name);
    if (twin && !twin.layoutOnly) return refuse("table_name_taken", `The normal floor plan already has a table named ${quoted([name])}. Give the extra table another name.`);
    const all = [...tables, ...added];
    const free = freePlace(all);
    added.push({
      id: twin?.id ?? tableCode(name, all.map((table) => table.id)),
      name: twin?.name ?? name,
      seats: wanted,
      zone: zone ?? twin?.zone ?? "",
      shape: shape ?? twin?.shape ?? "round",
      posX: x ?? twin?.posX ?? free.x,
      posY: y ?? twin?.posY ?? free.y,
      rotation: twin?.rotation ?? 0,
    });
  }
  const room: TableRow[] = [...tables.filter((table) => !added.some((row) => row.id === table.id)), ...added.map((table) => ({ ...table, layoutOnly: true }))];

  const unknown: string[] = [];
  const ids = (refs: string[] = []) =>
    refs.flatMap((ref) => {
      const table = find(room, ref);
      if (!table) unknown.push(ref);
      return table ? [table.id] : [];
    });
  const close = ids(asked.close);
  const open = ids(asked.open);
  const separate = ids(asked.separate);
  const joins = (asked.join ?? []).map((join) => ({ tables: [...new Set(ids(join.tables))], seats: join.seats }));
  const moves = (asked.move ?? []).map((move) => ({ ...move, id: ids([move.table])[0] }));
  if (unknown.length) return refuse("table_not_found", `No such table: ${quoted(unknown)}. Take the tables from listTables, and the extra ones from getLayouts.`);

  const named = new Map(room.map((table) => [table.id, table]));
  const both = close.filter((id) => open.includes(id) || added.some((table) => table.id === id));
  if (both.length) return refuse("invalid_request", `Both closed and in use: ${quoted(both.map((id) => named.get(id)!.name))}. Send each table once.`);
  const joined = joins.flatMap((join) => join.tables);
  if (new Set(joined).size !== joined.length || joins.some((join) => join.tables.length < 2)) {
    return refuse("invalid_request", "Each join takes two tables or more, and a table can be in one join only.");
  }

  const isExtra = (id: string) => named.get(id)!.layoutOnly;
  const extra = without([...new Set([...base.extra, ...added.map((table) => table.id), ...open.filter(isExtra)])], close);
  const closed = without([...new Set([...base.closed, ...close.filter((id) => !isExtra(id))])], open);
  const usable = room.filter((table) => (table.layoutOnly ? extra.includes(table.id) : !closed.includes(table.id)));
  const shut = joined.filter((id) => !usable.some((table) => table.id === id));
  if (shut.length) {
    return refuse("invalid_request", `Closed, so not to be joined: ${quoted(shut.map((id) => named.get(id)!.name))}. Open them in the same change, or join other tables.`);
  }
  const apart = [...separate, ...joined];
  const kept = base.joins.filter((join) => !join.tables.some((id) => apart.includes(id)));
  const moved = new Map(base.moved.map((place) => [place.id, place]));
  for (const { id, x, y, rotation } of moves) moved.set(id, { id, x, y, rotation: rotation ?? moved.get(id)?.rotation ?? named.get(id)!.rotation });
  return {
    ok: true,
    extraTables: added,
    changes: inOrder({
      closed,
      extra,
      // A join loses the tables that close, and its seats with them.
      joins: [
        ...tidyChanges({ ...NO_CHANGES, joins: kept }, usable).joins,
        ...joins.map((join) => ({ tables: join.tables, seats: join.seats ?? join.tables.reduce((sum, id) => sum + named.get(id)!.seats, 0) })),
      ],
      moved: [...moved.values()].filter((place) => {
        const table = named.get(place.id);
        return table && (!table.layoutOnly || extra.includes(table.id)) && (place.x !== table.posX || place.y !== table.posY || place.rotation !== table.rotation);
      }),
    }),
  };
}

/** The schedules in their order with this layout's own replaced by `asked`. A new one goes on top, as in the app. */
function withSchedules(all: LayoutSchedule[], layoutId: string, asked: z.infer<typeof scheduleInput>[]): { ok: true; schedules: LayoutSchedule[] } | Refusal {
  const own = all.filter((entry) => entry.layoutId === layoutId);
  const top: LayoutSchedule[] = [];
  const inPlace = new Map<string, LayoutSchedule>();
  for (const { id, first, weekdays, ...when } of asked) {
    const wanted = {
      layoutId,
      from: when.from ?? null,
      until: when.until ?? null,
      days: [...new Set(weekdays ?? [1, 2, 3, 4, 5, 6, 7])].sort(),
      start: when.start ?? null,
      end: when.end ?? null,
    };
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

const sameSchedule = (a: Omit<LayoutSchedule, "id">, b: Omit<LayoutSchedule, "id">) =>
  a.from === b.from && a.until === b.until && a.start === b.start && a.end === b.end && [...a.days].sort().join() === b.days.join();

export function layoutProposals({ api, timezone }: { api: VenueApi; timezone: string }) {
  /** "2026-12-20 23:30", in the restaurant's time. */
  const local = (iso: string) => {
    const at = localDateTime(new Date(iso), timezone);
    return `${at.date} ${at.time}`;
  };

  async function read(at: { date?: string; time?: string } = {}): Promise<{ ok: true; view: LayoutsView } | Refusal> {
    const answer = await api.get("/layouts", at);
    return answer.ok ? { ok: true, view: answer.data as LayoutsView } : refusalOf(answer);
  }

  async function readTables(): Promise<{ ok: true; tables: TableRow[] } | Refusal> {
    const answer = await api.get("/tables");
    if (!answer.ok) return refusalOf(answer);
    return {
      ok: true,
      tables: list(record(answer.data).tables).map((raw) => {
        const row = raw as Omit<TableRow, "layoutOnly"> & { layoutOnly?: true };
        return { id: row.id, name: row.name, seats: row.seats, zone: row.zone, shape: row.shape, posX: row.posX, posY: row.posY, rotation: row.rotation, layoutOnly: row.layoutOnly === true };
      }),
    };
  }

  function refusalOf({ code, details }: Extract<VenueAnswer, { ok: false }>): Refusal {
    const { by } = record(details);
    const message =
      code === "layouts_changed"
        ? `The layouts changed after you read them${by ? `, by ${JSON.stringify(by)}` : ""}. Nothing was applied. Read getLayouts again and work from what it says now.`
        : code === "invalid_request"
          ? "The app does not take this change. Check that the time is still to come and that every table and layout is there."
          : "The change could not be checked. Try again, or tell the person that it did not work.";
    return refuse(code, message, details);
  }

  const send = ({ method, path, body }: Request, toolCallId: string) => api[method](path, toolCallId, body);
  const layoutName = (view: LayoutsView, layoutId: string | null) => view.layouts.find((layout) => layout.id === layoutId)?.name ?? "normal";
  const noLayout = (view: LayoutsView, ref: string) =>
    refuse("layout_not_found", `No layout ${quoted([ref])}. ${view.layouts.length ? `There are ${quoted(view.layouts.map((layout) => layout.name))}.` : "There are none yet."}`);

  /**
   * The layout on during a stretch, as the start of changes made just for it. When another one takes over in between
   * there is no single start, and only the model can ask or tell which is meant.
   */
  async function onDuring(view: LayoutsView, when: object): Promise<{ ok: true; on: On } | Refusal> {
    // The API knows how long a day of the restaurant is, so it says where this one begins and ends.
    const tried = await api.post("/layouts/choices", "dry-run", { expectedVersion: view.version, dryRun: true, layoutId: null, when });
    if (!tried.ok) return refusalOf(tried);
    const known = new Set(view.choices.map((choice) => choice.id));
    const span = (tried.data as LayoutsView).choices.find((choice) => !known.has(choice.id));
    const now = new Date().toISOString();
    const start = span && span.startsAt > now ? span.startsAt : now;
    const at = async (iso: string) => {
      const { date, time } = localDateTime(new Date(iso), timezone);
      return read({ date, time });
    };
    const first = start === now ? { ok: true as const, view } : await at(start);
    if (!first.ok) return first;
    const { on } = first.view;
    const end = span?.endsAt;
    // Until someone changes it: it is for whatever the room is now.
    if (!end) return { ok: true, on };
    const days = [localDateTime(new Date(start), timezone).date, localDateTime(new Date(end), timezone).date];
    const moments = [
      on.until,
      ...view.choices.map((choice) => choice.startsAt),
      ...view.schedules.flatMap((entry) => (entry.start === null ? [] : days.map((day) => toTimestamp(day, entry.start!, timezone).toISOString()))),
    ].filter((iso): iso is string => iso !== null && iso > start && iso < end);
    for (const moment of [...new Set(moments)].sort()) {
      const later = await at(moment);
      if (!later.ok) return later;
      if (later.view.on.layoutId === on.layoutId && sameChanges(later.view.on.changes, on.changes)) continue;
      const names = [on, later.view.on].map((each) => layoutName(view, each.layoutId));
      return refuse(
        "layout_changes_meanwhile",
        `The layout changes during that time: ${names[0]} at the start, ${names[1]} from ${local(moment)}. Name the one to start from in \`layout\`, or propose one of the two stretches and the other after it.`,
      );
    }
    return { ok: true, on };
  }

  async function planSwitch(input: z.infer<typeof switchInput>, view: LayoutsView, tables: TableRow[]): Promise<Plan | Refusal> {
    const when = input.date
      ? { date: input.date, ...(input.from && input.to ? { start: input.from, end: input.to } : {}) }
      : { now: true, until: input.until === "changed" ? null : (input.until ?? "today") };
    let layoutId: string | null = null;
    let base: LayoutChanges = NO_CHANGES;
    if (input.layout === undefined) {
      const during = await onDuring(view, when);
      if (!during.ok) return during;
      layoutId = during.on.layoutId;
      base = during.on.changes;
    } else {
      const layout = find(view.layouts, input.layout);
      if (!layout && !same(input.layout, "normal")) return noLayout(view, input.layout);
      if (layout) {
        layoutId = layout.id;
        base = layout.changes;
      }
    }
    const asked = withTables(base, input, tables);
    if (!asked.ok) return asked;
    const kept = view.layouts.find((layout) => layout.id === layoutId)?.changes ?? NO_CHANGES;
    return {
      ok: true,
      subject: { kind: input.date ? "planned" : "now" },
      request: {
        method: "post",
        path: "/layouts/choices",
        body: { layoutId, when, extraTables: asked.extraTables, ...(changesTables(input) && !sameChanges(asked.changes, kept) ? { changes: asked.changes } : {}) },
      },
    };
  }

  /** The whole book as a PUT takes it, with the extra tables this change leaves without a layout taken away. */
  function saved(view: LayoutsView, next: Pick<LayoutsView, "layouts" | "schedules">, extraTables: ExtraTable[], subject: LayoutSubject): Plan {
    const kept = new Set(next.layouts.map((layout) => layout.id));
    const used = (layouts: LayoutsView["layouts"], choices: LayoutsView["choices"]) =>
      new Set([...layouts.map((layout) => layout.changes), ...choices.map((choice) => choice.changes ?? NO_CHANGES)].flatMap((changes) => changes.extra));
    const before = used(view.layouts, view.choices);
    const after = used(next.layouts, view.choices.filter((choice) => choice.changes || choice.layoutId === null || kept.has(choice.layoutId)));
    return {
      ok: true,
      subject,
      request: {
        method: "put",
        path: "/layouts",
        body: {
          ...next,
          extraTables: [
            ...view.extraTables.filter((table) => !extraTables.some((row) => row.id === table.id) && (after.has(table.id) || !before.has(table.id))),
            ...extraTables,
          ],
        },
      },
    };
  }

  function planSave(input: z.infer<typeof saveInput>, view: LayoutsView, tables: TableRow[]): Plan | Refusal {
    const current = input.layout === undefined ? undefined : find(view.layouts, input.layout);
    if (input.layout !== undefined && !current) return noLayout(view, input.layout);
    const asked = withTables(current?.changes ?? NO_CHANGES, input, tables);
    if (!asked.ok) return asked;
    const name = input.name ?? current!.name;
    const twin = view.layouts.find((layout) => layout.id !== current?.id && same(layout.name, name));
    // A new layout just like one there is, is that one: nothing is left to create.
    const layout = !current && twin && sameChanges(twin.changes, asked.changes) ? twin : undefined;
    if (twin && !layout) return refuse("layout_name_taken", `There is already a layout named ${quoted([twin.name])}. Change that one by naming it in \`layout\`, or choose another name.`);
    const id = layout?.id ?? current?.id ?? tableCode(name, view.layouts.map((row) => row.id));
    const next = { id, name: layout?.name ?? name, changes: asked.changes };
    const layouts = view.layouts.some((row) => row.id === id) ? view.layouts.map((row) => (row.id === id ? next : row)) : [...view.layouts, next];
    const timed = input.schedules ? withSchedules(view.schedules, id, input.schedules) : { ok: true as const, schedules: view.schedules };
    if (!timed.ok) return timed;
    return saved(view, { layouts, schedules: timed.schedules }, asked.extraTables, { kind: "saved", layoutId: id });
  }

  function planTakeBack({ what, plannedId }: z.infer<typeof takeBackInput>, view: LayoutsView): Plan | Refusal {
    if (what === "undo_last_change") {
      return view.undo
        ? { ok: true, subject: { kind: "undone" }, request: { method: "post", path: "/layouts/undo", body: {} } }
        : refuse("nothing_to_undo", "The last change of the layouts cannot be undone any more. Propose the change that gets what the person wants.");
    }
    const drop = (choiceId: string, kind: "ended" | "dropped"): Plan => ({
      ok: true,
      subject: { kind, choiceId },
      request: { method: "delete", path: `/layouts/choices/${encodeURIComponent(choiceId)}`, body: {} },
    });
    if (what === "end_current") {
      return view.on.choiceId
        ? drop(view.on.choiceId, "ended")
        : refuse(
            NOTHING_CHANGES,
            view.on.reason === "schedule"
              ? 'Nobody chose what is on now: it is on by its schedule. For the normal floor plan use switchLayout with "normal", and to change when it is on use saveLayout.'
              : "The normal floor plan is already on.",
          );
    }
    const now = new Date().toISOString();
    const planned = view.choices.filter((choice) => choice.startsAt > now);
    const choice = plannedId === undefined && planned.length === 1 ? planned[0] : planned.find((each) => each.id === plannedId);
    if (choice) return drop(choice.id, "dropped");
    return planned.length
      ? refuse("not_planned", "Say which one in `plannedId`, with the id from `planned` in getLayouts.")
      : refuse(NOTHING_CHANGES, "Nothing is planned.");
  }

  async function planOf(name: LayoutToolName, input: unknown, view: LayoutsView): Promise<Plan | Refusal> {
    if (name === "takeBackLayout") return planTakeBack(takeBackInput.parse(input), view);
    if (name === "removeLayout") {
      const { layout: ref } = removeInput.parse(input);
      const layout = find(view.layouts, ref);
      if (!layout) return refuse(NOTHING_CHANGES, noLayout(view, ref).message);
      const others = { layouts: view.layouts.filter((row) => row.id !== layout.id), schedules: view.schedules.filter((entry) => entry.layoutId !== layout.id) };
      return saved(view, others, [], { kind: "removed", layoutId: layout.id });
    }
    const room = await readTables();
    if (!room.ok) return room;
    return name === "switchLayout" ? planSwitch(switchInput.parse(input), view, room.tables) : planSave(saveInput.parse(input), view, room.tables);
  }

  /** The proposal tried against `was`: what it would leave, or why it cannot be done. Nothing is written. */
  async function tryOut(name: LayoutToolName, input: unknown, was: LayoutsView): Promise<{ ok: true; plan: Plan; proposal: Proposed } | Refusal> {
    const plan = await planOf(name, input, was);
    if (!plan.ok) return plan;
    const answer = await send({ ...plan.request, body: { ...plan.request.body, expectedVersion: was.version, dryRun: true } }, "dry-run");
    if (!answer.ok) return refusalOf(answer);
    const view = answer.data as LayoutsView;
    if (contentOf(was) === contentOf(view)) return refuse(NOTHING_CHANGES, "The layouts are already like this, so there is nothing to change. Tell the person so.");
    return { ok: true, plan, proposal: { ok: true, subject: subjectOf(plan, was, view), was, view } };
  }

  /** A choice gets its id when it is made, so the one that was not there before is the one this made. */
  function subjectOf({ subject }: Plan, was: LayoutsView, view: LayoutsView): LayoutSubject {
    if (subject.kind !== "now" && subject.kind !== "planned") return subject;
    const known = new Set(was.choices.map((choice) => choice.id));
    const choiceId = view.choices.find((choice) => !known.has(choice.id))?.id;
    return { kind: view.on.choiceId === choiceId ? "now" : "planned", choiceId };
  }

  /** Who changed the layouts after the version that the proposal was made against. */
  async function changedSince(input: unknown): Promise<Refusal> {
    const answer = await api.post("/layouts/undo", "dry-run", { expectedVersion: record(input).version, dryRun: true });
    return refusalOf(answer.ok ? { ok: false, code: "layouts_changed" } : answer);
  }

  async function propose(name: LayoutToolName, input: unknown): Promise<LayoutProposal> {
    const now = await read();
    if (!now.ok) return now;
    if (now.view.version !== record(input).version) return changedSince(input);
    const tried = await tryOut(name, input, now.view);
    return tried.ok ? tried.proposal : tried;
  }

  async function apply(name: LayoutToolName, input: unknown, toolCallId: string): Promise<LayoutProposal | { ok: true; already: true; view: LayoutsView }> {
    const now = await read();
    if (!now.ok) return now;
    const tried = await tryOut(name, input, now.view);
    if (now.view.version !== record(input).version) {
      // An approval sent again after its answer was lost finds its own change there. Anything else is not applied.
      return !tried.ok && tried.code === NOTHING_CHANGES ? { ok: true, already: true, view: now.view } : changedSince(input);
    }
    if (!tried.ok) return tried;
    const { plan, proposal } = tried;
    const answer = await send({ ...plan.request, body: { ...plan.request.body, expectedVersion: proposal.was.version } }, toolCallId);
    if (!answer.ok) return refusalOf(answer);
    const view = answer.data as LayoutsView;
    return { ok: true, subject: subjectOf(plan, proposal.was, view), was: proposal.was, view };
  }

  const refused = new Map<string, Refusal>();
  let waiting: string | undefined;
  const isLayoutTool = (name: string): name is LayoutToolName => name in inputs;

  return {
    /** The proposal of a card, worked out again from its tool call. Undefined for what is not one. */
    async preview(name: string, input: unknown): Promise<LayoutProposal | undefined> {
      if (!isLayoutTool(name) || !inputs[name].safeParse(input).success) return undefined;
      return propose(name, input);
    },

    /**
     * Whether a call can not become a card: it cannot be done, or another change of the layouts already waits for the
     * person. Such a call is answered with the reason and never writes.
     */
    async refuses({ toolName, toolCallId, input }: { toolName: string; toolCallId: string; input: unknown }): Promise<boolean> {
      if (!isLayoutTool(toolName)) return false;
      if (waiting !== undefined && waiting !== toolCallId) {
        refused.set(toolCallId, refuse("one_at_a_time", "Another change of the layouts already waits for the person. Propose this one after they decided."));
        return true;
      }
      waiting = toolCallId;
      const proposal = await propose(toolName, input);
      if (proposal.ok) return false;
      waiting = undefined;
      // A version that is behind stays behind, so `apply` can be left to tell this call sent twice from a late one.
      if (proposal.code !== "layouts_changed") refused.set(toolCallId, proposal);
      return true;
    },

    async run(name: LayoutToolName, input: unknown, toolCallId: string) {
      const refusal = refused.get(toolCallId);
      if (refusal) return refusal;
      waiting = undefined;
      return apply(name, input, toolCallId);
    },

    read,
    readTables,

    /** The layouts in words the model can use: names for tables and layouts, and the restaurant's own time. */
    describe(view: LayoutsView, tables: { id: string; name: string }[]) {
      const names = new Map([...tables, ...view.extraTables].map((table) => [table.id, table.name]));
      const name = (id: string) => names.get(id) ?? id;
      const inWords = ({ closed, extra, joins, moved }: LayoutChanges) => ({
        closes: closed.map(name),
        joins: joins.map((join) => ({ tables: join.tables.map(name), seats: join.seats })),
        extraTables: extra.map(name),
        moves: moved.map(({ id, x, y, rotation }) => ({ table: name(id), x, y, rotation })),
      });
      const now = new Date().toISOString();
      const { on } = view;
      return {
        version: view.version,
        on: {
          layout: layoutName(view, on.layoutId),
          changedJustForThisTime: on.changed,
          why: on.reason === "choice" ? `chosen by ${on.by}` : on.reason === "schedule" ? "its schedule" : "nothing else is on",
          until: on.until ? local(on.until) : on.reason === "choice" ? "someone changes it" : "no end",
          ...inWords(on.changes),
        },
        layouts: view.layouts.map((layout) => ({ id: layout.id, name: layout.name, ...inWords(layout.changes) })),
        schedules: view.schedules.map(({ id, layoutId, from, until, days, start, end }) => ({ id, layout: layoutName(view, layoutId), from, until, weekdays: days, start, end })),
        planned: view.choices
          .filter((choice) => choice.startsAt > now)
          .map((choice) => ({
            id: choice.id,
            layout: layoutName(view, choice.layoutId),
            from: local(choice.startsAt),
            until: choice.endsAt ? local(choice.endsAt) : "someone changes it",
            by: choice.by,
            ...(choice.changes ? { changedJustForThisTime: true, ...inWords(choice.changes) } : {}),
          })),
        extraTables: view.extraTables.map(({ id, name: own, seats, zone }) => ({ id, name: own, seats, zone: zone || undefined })),
        needTable: view.needTable.map(({ date, parties }) => ({
          date,
          parties: parties.map((party) => ({ reservationId: party.id, time: party.time, guestName: party.guestName || undefined, partySize: party.partySize, tables: party.tables.map(name) })),
        })),
        canUndoChangeBy: view.undo?.by,
      };
    },
  };
}
export type LayoutProposals = ReturnType<typeof layoutProposals>;

export function layoutTools(layouts: LayoutProposals) {
  /** The app keeps the whole answer for its card. The model gets it in words. */
  const toModelOutput = async ({ output }: { output: unknown }) => {
    const { ok, view, undone, already } = record(output);
    if (ok !== true || !view) return { type: "json" as const, value: output as never };
    // What the answer says is then no longer true, and only getLayouts knows what is.
    if (undone) return { type: "json" as const, value: { ok, undone: true, message: "Taken back by the person. getLayouts says how the layouts are now." } };
    const room = await layouts.readTables();
    // A change waits for the person before it runs, so one that has a result is no longer waiting.
    const said = { ok, applied: true, message: "The person approved this and it is in place.", ...(already ? { already } : {}), ...layouts.describe(view as LayoutsView, room.ok ? room.tables : []) };
    return { type: "json" as const, value: JSON.parse(JSON.stringify(said)) as never };
  };

  return {
    getLayouts: tool({
      description:
        "The floor layouts: which one is on now, or at a date and time, why and until when; every layout with what it changes of the normal floor plan (closed, joined, extra and moved tables); when each is on by itself, where the first in the list that applies wins; what is planned; and the booked parties to come that need another table because of it. A table that a layout closes cannot be booked or suggested while it is on. Read it before any change of the layouts.",
      inputSchema: z
        .object({ date: date.optional(), time: time.optional() })
        .refine((input) => input.time === undefined || input.date !== undefined, "Send the `date` with a `time`. Without both it is now"),
      execute: async ({ date, time }) => {
        const [now, room] = await Promise.all([layouts.read(time === undefined ? {} : { date, time }), layouts.readTables()]);
        if (!now.ok) return now;
        if (!room.ok) return room;
        const { on, ...said } = layouts.describe(now.view, room.tables);
        // Which one is on can change within a day, so a date alone does not say it.
        if (date !== undefined && time === undefined) return { ok: true as const, on: "Send a `time` too to know which is on then", ...said };
        return { ok: true as const, on, ...said };
      },
    }),

    switchLayout: tool({
      description: `Change the room for a time: use a layout or the normal floor plan, or close, open, join, separate, add or move tables just for then, or both. Use it whenever tables cannot be used, or are set up differently, now or on a date. While it is on, closed tables take no reservations and no suggestion uses them. Booked parties keep their reservation, and the answer lists under needTable those that need another table. ${TABLES_BY} ${APPROVED}`,
      inputSchema: switchInput,
      execute: (input, { toolCallId }) => layouts.run("switchLayout", input, toolCallId),
      toModelOutput,
    }),

    saveLayout: tool({
      description: `Create a layout to use again, or change one: its name, what it does with the tables, and when it is on by itself. Send only what changes: the table changes are added to what the layout already does. To use a layout now or on a date, use switchLayout. ${TABLES_BY} ${APPROVED}`,
      inputSchema: saveInput,
      execute: (input, { toolCallId }) => layouts.run("saveLayout", input, toolCallId),
      toModelOutput,
    }),

    removeLayout: tool({
      description: `Delete a layout, with its schedules and any plan to use it. To stop using it for now, use takeBackLayout or switchLayout. ${APPROVED}`,
      inputSchema: removeInput,
      execute: (input, { toolCallId }) => layouts.run("removeLayout", input, toolCallId),
      toModelOutput,
    }),

    takeBackLayout: tool({
      description: `End what someone chose for now, so that what would be on without it comes back; drop something planned; or undo the last change of the layouts. ${APPROVED}`,
      inputSchema: takeBackInput,
      execute: (input, { toolCallId }) => layouts.run("takeBackLayout", input, toolCallId),
      toModelOutput,
    }),
  };
}
