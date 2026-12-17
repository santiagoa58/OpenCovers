import type { Translate } from "@/i18n";
import type { FloorLayout, LayoutChanges, LayoutChoice, Layouts } from "@/lib/api";
import { shortDate } from "@/lib/layout-words";
import { NO_CHANGES } from "@/lib/layouts";
import type { LayoutDraft } from "./layout-draft";

/**
 * What is edited: a layout (`null` for a new one, which can start `from` changes), or changes just for a time. `choice`
 * is the one those changes are on with already, when they are edited again.
 */
export type LayoutEdit =
  | { kind: "layout"; layout: FloorLayout | null; from?: LayoutChanges }
  | { kind: "time"; layoutId: string | null; changes: LayoutChanges; date: string | null; choice?: LayoutChoice };

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What the editor starts from: the changes of the layout, or of the time, and every extra table there is. */
export const startDraft = (view: Layouts, edit: LayoutEdit): LayoutDraft => ({
  changes: edit.kind === "time" ? edit.changes : (edit.layout?.changes ?? edit.from ?? NO_CHANGES),
  extras: view.extraTables,
});

export const startNameOf = (edit: LayoutEdit) => (edit.kind === "layout" ? (edit.layout?.name ?? "") : "");

/** What is wrong with the name of the layout, if anything. Changes for a time have no name. */
export function nameProblemOf(edit: LayoutEdit, name: string, view: Layouts, t: Translate): string | null {
  if (edit.kind === "time") return null;
  if (!name.trim()) return t("layouts.edit.nameMissing");
  const taken = view.layouts.some((layout) => layout.id !== edit.layout?.id && layout.name.toLowerCase() === name.trim().toLowerCase());
  return taken ? t("layouts.edit.nameTaken") : null;
}

export function titleOf(edit: LayoutEdit, t: Translate): string {
  if (edit.kind === "time") return edit.date ? t("layouts.edit.dateTitle", { date: shortDate(edit.date) }) : t("layouts.edit.nowTitle");
  return edit.layout ? t("layouts.edit.title", { name: edit.layout.name }) : t("layouts.edit.newTitle");
}

/** A new layout that is the same as the normal plan, or changes for a time that change nothing, are not worth keeping. */
export function isReady(edit: LayoutEdit, draft: LayoutDraft, changed: boolean, dirty: boolean): boolean {
  if (edit.kind === "time") return changed;
  return edit.layout ? dirty : !same(draft.changes, NO_CHANGES);
}

/** The names of the other layouts that use this extra table. */
export function layoutsUsing(view: Layouts, edit: LayoutEdit, tableId: string | undefined): string[] {
  if (tableId === undefined) return [];
  const own = edit.kind === "layout" ? edit.layout?.id : undefined;
  return view.layouts.filter((layout) => layout.id !== own && layout.changes.extra.includes(tableId)).map((layout) => layout.name);
}
