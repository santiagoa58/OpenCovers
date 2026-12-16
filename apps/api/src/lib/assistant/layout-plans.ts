import type { z } from "zod";
import { NO_CHANGES, type LayoutChanges } from "../layout-room";
import type { LayoutsView } from "../layouts";
import { noLayout, readTables, type LayoutContext } from "./layout-api";
import { find, quoted, same, sameChanges } from "./layout-changes";
import { changesTables, removeInput, saveInput, switchInput, takeBackInput, type LayoutToolName } from "./layout-inputs";
import { onDuring } from "./layout-on-during";
import { withSchedules } from "./layout-schedule-changes";
import { withTables } from "./layout-table-changes";
import { NOTHING_CHANGES, refuse, type ExtraTable, type LayoutSubject, type Plan, type Refusal, type TableRow } from "./layout-types";
import { tableCode } from "./setup-helpers";

type SwitchInput = z.infer<typeof switchInput>;

function whenOf(input: SwitchInput) {
  if (input.date) return { date: input.date, ...(input.from && input.to ? { start: input.from, end: input.to } : {}) };
  return { now: true, until: input.until === "changed" ? null : (input.until ?? "today") };
}

/** The layout a switch starts from, and what it changes already: the one named, or whatever is on during the stretch. */
async function startOf(ctx: LayoutContext, input: SwitchInput, view: LayoutsView, when: object): Promise<{ ok: true; layoutId: string | null; base: LayoutChanges } | Refusal> {
  if (input.layout === undefined) {
    const during = await onDuring(ctx, view, when);
    if (!during.ok) return during;
    return { ok: true, layoutId: during.on.layoutId, base: during.on.changes };
  }
  const layout = find(view.layouts, input.layout);
  if (!layout && !same(input.layout, "normal")) return noLayout(view, input.layout);
  return { ok: true, layoutId: layout?.id ?? null, base: layout?.changes ?? NO_CHANGES };
}

async function planSwitch(ctx: LayoutContext, input: SwitchInput, view: LayoutsView, tables: TableRow[]): Promise<Plan | Refusal> {
  const when = whenOf(input);
  const start = await startOf(ctx, input, view, when);
  if (!start.ok) return start;
  const { layoutId } = start;
  const asked = withTables(start.base, input, tables);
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
  const name = input.name ?? current?.name ?? "";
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

const drop = (choiceId: string, kind: "ended" | "dropped"): Plan => ({
  ok: true,
  subject: { kind, choiceId },
  request: { method: "delete", path: `/layouts/choices/${encodeURIComponent(choiceId)}`, body: {} },
});

function endCurrent(view: LayoutsView): Plan | Refusal {
  if (view.on.choiceId) return drop(view.on.choiceId, "ended");
  return refuse(
    NOTHING_CHANGES,
    view.on.reason === "schedule"
      ? 'Nobody chose what is on now: it is on by its schedule. For the normal floor plan use switchLayout with "normal", and to change when it is on use saveLayout.'
      : "The normal floor plan is already on.",
  );
}

function dropPlanned(view: LayoutsView, plannedId: string | undefined): Plan | Refusal {
  const now = new Date().toISOString();
  const planned = view.choices.filter((choice) => choice.startsAt > now);
  const choice = plannedId === undefined && planned.length === 1 ? planned[0] : planned.find((each) => each.id === plannedId);
  if (choice) return drop(choice.id, "dropped");
  return planned.length
    ? refuse("not_planned", "Say which one in `plannedId`, with the id from `planned` in getLayouts.")
    : refuse(NOTHING_CHANGES, "Nothing is planned.");
}

function planTakeBack({ what, plannedId }: z.infer<typeof takeBackInput>, view: LayoutsView): Plan | Refusal {
  if (what === "undo_last_change") {
    return view.undo
      ? { ok: true, subject: { kind: "undone" }, request: { method: "post", path: "/layouts/undo", body: {} } }
      : refuse("nothing_to_undo", "The last change of the layouts cannot be undone any more. Propose the change that gets what the person wants.");
  }
  return what === "end_current" ? endCurrent(view) : dropPlanned(view, plannedId);
}

function planRemove(input: unknown, view: LayoutsView): Plan | Refusal {
  const { layout: ref } = removeInput.parse(input);
  const layout = find(view.layouts, ref);
  if (!layout) return refuse(NOTHING_CHANGES, noLayout(view, ref).message);
  const others = { layouts: view.layouts.filter((row) => row.id !== layout.id), schedules: view.schedules.filter((entry) => entry.layoutId !== layout.id) };
  return saved(view, others, [], { kind: "removed", layoutId: layout.id });
}

/** What the tool call would write: the request, and which part of the view it is about. */
export async function planOf(ctx: LayoutContext, name: LayoutToolName, input: unknown, view: LayoutsView): Promise<Plan | Refusal> {
  if (name === "takeBackLayout") return planTakeBack(takeBackInput.parse(input), view);
  if (name === "removeLayout") return planRemove(input, view);
  const room = await readTables(ctx);
  if (!room.ok) return room;
  return name === "switchLayout" ? planSwitch(ctx, switchInput.parse(input), view, room.tables) : planSave(saveInput.parse(input), view, room.tables);
}

