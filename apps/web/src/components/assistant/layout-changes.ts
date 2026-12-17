import { currentLocale, t } from "@/i18n";
import { venueMoment } from "@/lib/date";
import type { LayoutChanges, LayoutChoice, Layouts, LayoutSchedule, Table } from "@/lib/api";
import type { LayoutSubject } from "@/lib/assistant-api";
import { changesText, layoutName, onNowText, plannedText, scheduleText } from "@/lib/layout-words";
import { NO_CHANGES, schedulesMeet } from "@/lib/layouts";
import { record, text } from "./changes";
import type { SetupRow } from "./setup-changes";

/**
 * What a change of the floor layouts does, in words. It reads the layouts as they are and as the server said the change
 * leaves them, so a card says what will be true and its record says what is.
 */

export interface LayoutOutcome {
  subject: LayoutSubject;
  was: Layouts;
  view: Layouts;
}

/** The answer of an applied call. Null for one that failed, or that found everything done already. */
export function layoutOutcome(output: Record<string, unknown> | null): LayoutOutcome | null {
  return output?.ok === true && output.subject && output.was && output.view ? (output as unknown as LayoutOutcome) : null;
}

const list = (names: string[]) => new Intl.ListFormat(currentLocale(), { type: "conjunction" }).format(names);
const isPlanned = (choice: LayoutChoice) => Date.parse(choice.startsAt) > Date.now();
const choiceName = (view: Layouts, choice: LayoutChoice) => layoutName(view, choice.layoutId, choice.changes !== null);
const changesOf = (view: Layouts, layoutId: string | null | undefined) => view.layouts.find((layout) => layout.id === layoutId)?.changes ?? NO_CHANGES;
const schedulesOf = (view: Layouts, layoutId: string | undefined) => view.schedules.filter((entry) => entry.layoutId === layoutId);
const whenOf = (schedules: LayoutSchedule[]) => schedules.map(scheduleText).join("; ");

/** What is true once the change is applied: the same sentence on the card and on its record. */
export function layoutSentence({ subject, was, view }: LayoutOutcome): string {
  const name = layoutName(view, subject.layoutId ?? null);
  switch (subject.kind) {
    case "planned": {
      const choice = view.choices.find((each) => each.id === subject.choiceId);
      return choice ? t("layouts.said.planned", { name: choiceName(view, choice), date: plannedText(choice) }) : onNowText(view);
    }
    case "dropped": {
      const choice = was.choices.find((each) => each.id === subject.choiceId);
      return choice ? t("layouts.said.plannedGone", { name: choiceName(was, choice), date: plannedText(choice) }) : onNowText(view);
    }
    case "removed":
      return t("layouts.list.deleted", { name: layoutName(was, subject.layoutId ?? null) });
    case "saved": {
      const before = whenOf(schedulesOf(was, subject.layoutId));
      const after = whenOf(schedulesOf(view, subject.layoutId));
      if (before !== after && after) return `${t("layouts.edit.saved", { name })} ${t("layouts.schedule.saved", { name, when: after })}`;
      const isNew = !was.layouts.some((layout) => layout.id === subject.layoutId);
      return t(isNew ? "layouts.edit.savedNew" : "layouts.edit.saved", { name });
    }
    default:
      return onNowText(view);
  }
}

/** One line for each thing that changes. Something that was not there before is said on its own. */
function changed(label: string, before: string, after: string, isNew = false): SetupRow[] {
  if (before === after) return [];
  const none = t("assistant.value.empty");
  return isNew || !before ? [{ label, after: after || none }] : [{ label, before, after: after || none }];
}

/** The tables of some changes by name, one line for each way they differ from the normal floor plan. */
function tableLines(changes: LayoutChanges, view: Layouts, tables: Table[]) {
  const byId = new Map([...tables, ...view.extraTables].map((table) => [table.id, table]));
  const name = (id: string) => byId.get(id)?.name || id;
  return {
    closed: changes.closed.map(name).join(", "),
    joined: changes.joins
      .map((join) => t("assistant.value.joined", { tables: join.tables.map(name).join(" + "), seats: t("common.seats", { count: join.seats }) }))
      .join(", "),
    extra: changes.extra.map((id) => t("assistant.value.joined", { tables: name(id), seats: t("common.seats", { count: byId.get(id)?.seats ?? 0 }) })).join(", "),
    moved: changes.moved.map((place) => name(place.id)).join(", "),
    // Where an extra table is and how it looks, to tell when only that changes.
    looks: JSON.stringify(changes.extra.map((id) => byId.get(id))),
  };
}

function tableRows(after: LayoutChanges, view: Layouts, tables: Table[], before?: { changes: LayoutChanges; view: Layouts }): SetupRow[] {
  const now = tableLines(after, view, tables);
  const then = before && tableLines(before.changes, before.view, tables);
  const row = (label: string, key: keyof typeof now) => changed(label, then?.[key] ?? "", now[key], !then);
  // A table moved again keeps its name on the line, so only the place tells.
  const movedAgain = before && now.moved !== "" && then?.moved === now.moved && JSON.stringify(before.changes.moved) !== JSON.stringify(after.moved);
  const extraAgain = then && now.extra !== "" && then.extra === now.extra && then.looks !== now.looks;
  return [
    ...row(t("layouts.edit.closed"), "closed"),
    ...row(t("assistant.field.joined"), "joined"),
    ...(extraAgain ? [{ label: t("assistant.field.extraTables"), after: now.extra }] : row(t("assistant.field.extraTables"), "extra")),
    ...(movedAgain ? [{ label: t("assistant.field.moved"), after: now.moved }] : row(t("assistant.field.moved"), "moved")),
  ];
}

/** What is different about the room right now: how it will be, and which tables can be used again. */
function roomRows({ was, view }: LayoutOutcome, tables: Table[]): SetupRow[] {
  if (JSON.stringify(was.on.changes) === JSON.stringify(view.on.changes)) return [];
  const back = tableLines({ ...NO_CHANGES, closed: was.on.changes.closed.filter((id) => !view.on.changes.closed.includes(id)) }, was, tables).closed;
  return [...tableRows(view.on.changes, view, tables), ...changed(t("assistant.field.tablesOpenAgain"), "", back)];
}

/** Every difference between the layouts before and after, for undoing a change that nobody here has seen. */
function everyRow(outcome: LayoutOutcome, tables: Table[]): SetupRow[] {
  const { was, view } = outcome;
  const names = (each: Layouts) => each.layouts.map((layout) => layout.name).join(", ");
  const planned = (each: Layouts) => each.choices.filter(isPlanned).map((choice) => `${choiceName(each, choice)}, ${plannedText(choice)}`).join("; ");
  const schedules = (each: Layouts) => each.schedules.map((entry) => `${layoutName(each, entry.layoutId)}, ${scheduleText(entry)}`).join("; ");
  return [
    ...roomRows(outcome, tables),
    ...changed(t("layouts.list.title"), names(was), names(view)),
    ...view.layouts.flatMap((layout) => {
      const before = was.layouts.find((each) => each.id === layout.id);
      return before ? changed(layout.name, changesText(before.changes, [...tables, ...was.extraTables]), changesText(layout.changes, [...tables, ...view.extraTables])) : [];
    }),
    ...changed(t("layouts.list.schedules"), schedules(was), schedules(view)),
    ...changed(t("layouts.sheet.planned"), planned(was), planned(view)),
  ];
}

export function layoutRows(outcome: LayoutOutcome, tables: Table[]): SetupRow[] {
  const { subject, was, view } = outcome;
  switch (subject.kind) {
    case "planned": {
      const choice = view.choices.find((each) => each.id === subject.choiceId);
      return choice ? tableRows(choice.changes ?? changesOf(view, choice.layoutId), view, tables) : [];
    }
    case "dropped":
      return [];
    case "undone":
      return everyRow(outcome, tables);
    case "removed": {
      const planned = was.choices.filter((choice) => isPlanned(choice) && !view.choices.some((each) => each.id === choice.id));
      const gone = [...schedulesOf(was, subject.layoutId).map(scheduleText), ...planned.map(plannedText)].join("; ");
      return [...changed(t("assistant.field.alsoRemoved"), "", gone), ...roomRows(outcome, tables)];
    }
    case "saved": {
      const before = was.layouts.find((layout) => layout.id === subject.layoutId);
      const after = changesOf(view, subject.layoutId);
      const whenBefore = whenOf(schedulesOf(was, subject.layoutId));
      return [
        ...(before ? changed(t("assistant.field.name"), before.name, layoutName(view, subject.layoutId ?? null)) : []),
        ...tableRows(after, view, tables, before && { changes: before.changes, view: was }),
        // The sentence on top says when it will be on. What it was before is only here.
        ...(whenBefore ? changed(t("layouts.list.schedules"), whenBefore, whenOf(schedulesOf(view, subject.layoutId))) : []),
      ];
    }
    default:
      return roomRows(outcome, tables);
  }
}

/** What the person could not guess from the lines: other layouts that this touches, and which one wins. */
export function layoutNotes({ subject, was, view }: LayoutOutcome): string[] {
  const notes: string[] = [];
  const own = subject.kind === "saved" ? subject.layoutId : undefined;
  const name = layoutName(view, own ?? null);
  if (own && view.on.layoutId === own) notes.push(t("assistant.layout.onNow", { name }));
  if (own && whenOf(schedulesOf(was, own)) !== whenOf(schedulesOf(view, own))) {
    const mine = schedulesOf(view, own);
    const others = (above: boolean) => [
      ...new Set(
        view.schedules.flatMap((entry, index) =>
          entry.layoutId !== own && mine.some((each) => index < view.schedules.indexOf(each) === above && schedulesMeet(each, entry)) ? [layoutName(view, entry.layoutId)] : [],
        ),
      ),
    ];
    const [higher, lower] = [others(true), others(false)];
    if (lower.length) notes.push(t("layouts.schedule.before", { name, names: list(lower) }));
    if (higher.length) notes.push(t("layouts.schedule.after", { name, names: list(higher) }));
  }
  const edited = view.extraTables.filter((table) => {
    const before = was.extraTables.find((each) => each.id === table.id);
    return before && JSON.stringify(before) !== JSON.stringify(table);
  });
  const sharing = subject.kind === "undone" ? [] : view.layouts.filter((layout) => layout.id !== own && edited.some((table) => layout.changes.extra.includes(table.id)));
  if (sharing.length) notes.push(t("layouts.extra.shared", { layouts: list(sharing.map((layout) => layout.name)) }));
  if (subject.kind === "undone" && was.undo) notes.push(t("assistant.layout.undoes", { name: was.undo.by }));
  return notes;
}

/** Why a change of the layouts cannot be applied, or was not, and what to do. */
export function layoutRefusal({ code, details }: { code?: unknown; details?: unknown }, applied: boolean): string {
  const name = text(record(details).by);
  if (code === "layouts_changed") {
    if (!name) return t(applied ? "assistant.layout.changedApplied" : "assistant.layout.changed");
    return t(applied ? "assistant.layout.changedByApplied" : "assistant.layout.changedBy", { name });
  }
  if (code === "nothing_changes") return t("assistant.card.nothingChanges");
  return t(applied ? "assistant.card.failed" : "assistant.layout.notPossible");
}


/**
 * Where on the floor screen a change can be seen: the day, and the time when it covers only part of that day. Both null
 * is the floor now. Null when the change leaves nothing on the floor to look at (a layout saved, a plan taken back).
 */
export function floorPlace({ subject, view }: LayoutOutcome): { date: string | null; time: string | null } | null {
  if (subject.kind === "now") return { date: null, time: null };
  const choice = subject.kind === "planned" ? view.choices.find((each) => each.id === subject.choiceId) : undefined;
  if (!choice) return null;
  const start = venueMoment(choice.startsAt);
  return choice.allDay ? { date: choice.date, time: null } : { date: start.date, time: start.time };
}
