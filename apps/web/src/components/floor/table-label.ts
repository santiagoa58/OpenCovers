import type { Translate } from "@/i18n";
import type { CanvasTable, TableTone } from "./canvas-model";
import { TONE_LABEL, TONE_WHEN } from "./canvas-styles";
import { guestsText } from "./guests-text";
import type { PlanState, TableFacts } from "./table-facts";

/** The words a table's name and labels are made of. */
export interface TableWords {
  tr: Translate;
  displayTime: (time: string) => string;
  tableNames: Record<string, string>;
}

/** A table as a floor layout leaves it: closed, joined with others, or as it is. */
function layoutLabel(table: CanvasTable, { tr, tableNames }: TableWords): string {
  const seats = tr("common.seats", { count: table.seats });
  if (table.closed) return tr("layouts.edit.tableClosed", { name: table.name, seats });
  if (!table.joined) return tr("layouts.edit.tableLabel", { name: table.name, seats });
  const others = table.joined.tables.filter((id) => id !== table.id).map((id) => tableNames[id] ?? "");
  return tr("layouts.edit.tableJoined", { name: table.name, others: others.join(" + ") });
}

/** A free table is named by its own text, unless it is joined or cannot take a full booking. */
function freeLabel(table: CanvasTable, { tr, displayTime, tableNames }: TableWords): string | undefined {
  if (table.joined) {
    return tr("floor.table.joinedLabel", {
      names: table.joined.tables.map((id) => tableNames[id] ?? "").join(" + "),
      seats: tr("common.seats", { count: table.joined.seats }),
    });
  }
  if (table.bookable !== false) return undefined;
  if (table.next) {
    return tr("floor.table.freeUntilLabel", {
      name: table.name,
      seats: tr("common.seats", { count: table.seats }),
      time: displayTime(table.next.time),
    });
  }
  return tr("floor.table.bookingConflict", { name: table.name, seats: table.seats });
}

/** A table a party holds: who, how many and until when. */
function heldLabel(table: CanvasTable, facts: TableFacts, { tr, displayTime }: TableWords): string {
  const key = facts.shownTime ? TONE_LABEL[facts.tone as Exclude<TableTone, "free">] : "floor.table.occupiedLabel";
  return tr(key, {
    name: table.name,
    guest: table.guestName || tr("floor.table.reserved"),
    guests: guestsText(table.partySize),
    time: facts.shownTime ? displayTime(facts.shownTime) : "",
  });
}

/** The accessible name of a table node. A free table is named by its own text, so the name contains what is drawn. */
export function tableLabel(table: CanvasTable, facts: TableFacts, plan: PlanState, words: TableWords): string | undefined {
  if (plan.picking || facts.closedHere) return layoutLabel(table, words);
  if (facts.seatable) return freeLabel(table, words);
  if (plan.mode === "view") return heldLabel(table, facts, words);
  if (plan.arranging) {
    return words.tr("floor.arrange.tableNamed", { name: table.name, seats: words.tr("common.seats", { count: table.seats }) });
  }
  return undefined;
}

/** What a table node is to assistive technology: a button to act on, a group to arrange, or a picture. */
export function tableRole(facts: TableFacts, plan: PlanState): "button" | "group" | "img" | undefined {
  if (facts.seatable || facts.movableInView || plan.picking) return "button";
  if (plan.arranging) return "group";
  if (facts.closedHere) return "img";
  return undefined;
}

/**
 * What a table node says to assistive technology: its role, with the state and the name that go with it. While
 * tables are picked each one is a button that is pressed or not. A node with no role is a plain box, which takes no
 * name: what is drawn in it is read instead.
 */
export function tableSemantics(
  table: CanvasTable,
  facts: TableFacts,
  plan: PlanState,
  words: TableWords,
): { role?: NonNullable<ReturnType<typeof tableRole>>; "aria-pressed"?: boolean; "aria-label"?: string } {
  const role = tableRole(facts, plan);
  if (!role) return {};
  const label = tableLabel(table, facts, plan, words);
  return plan.picking ? { role, "aria-pressed": facts.chosen, "aria-label": label } : { role, "aria-label": label };
}

/** A table takes the focus when it can be acted on or arranged. */
export function focusable(facts: TableFacts, plan: PlanState): boolean {
  return Boolean(facts.seatable || facts.movableInView || plan.arranging || plan.picking);
}

/** The time under a table: until when the party holds it, or when the next one is due at a free table. */
export function nameTagTime(
  table: CanvasTable,
  facts: TableFacts,
  { tr, compactTime }: { tr: Translate; compactTime: (time: string) => string },
): string {
  if (!table.occupied) return tr("floor.tag.next", { time: compactTime(table.next?.time ?? "") });
  if (!facts.shownTime) return tr("floor.table.reserved");
  return tr(TONE_WHEN[facts.tone as Exclude<TableTone, "free">], { time: compactTime(facts.shownTime) });
}
