import type { Reservation, Table } from "@/lib/api";
import { apiErrorText } from "@/lib/error-message";
import type { Translate } from "@/i18n";
import { DONE, FINAL_NOTE, REFUSED } from "./change-card-words";
import {
  changedCount,
  changeKind,
  count,
  isLayout,
  modifyRows,
  names,
  partiesAsked,
  record,
  refusedOnes,
  resultReservation,
  shortDate,
  tableNames,
  tablesAsked,
  text,
  undoneIds,
  type ToolCall,
} from "./changes";
import { layoutRefusal, layoutSentence, type LayoutOutcome } from "./layout-changes";

/** What the words about a settled change are made from. */
export interface WordsContext {
  t: Translate;
  time: (time: string) => string;
  tables: Table[];
  /** The reservation as it was before the change, when the change is about one. */
  snapshot: Reservation | undefined;
  layout: LayoutOutcome | null;
}

/** A change of a reservation's tables or time, in a sentence. */
function editSentence(call: ToolCall, { t, time, tables, snapshot }: WordsContext): string {
  const rows = snapshot ? modifyRows(call, snapshot, tables) : [];
  const only = rows.length === 1 ? rows[0] : undefined;
  const moved = names(call.input.tables);
  if (changeKind(call) === "move" && moved?.length) return t("assistant.done.movedTables", { tables: tableNames(moved, tables).join(", ") });
  if (only?.field === "tables" && Array.isArray(only.after)) return t("assistant.done.movedTables", { tables: only.after.join(", ") });
  if (only?.field === "time") return t("assistant.done.movedTime", { time: time(String(only.after)) });
  return t("assistant.done.updated");
}

/** A saved opening hours or table: added when there was nothing before. */
function savedSentence(call: ToolCall, t: Translate): string {
  const added = call.output?.before === null;
  if (changeKind(call) === "hoursSave") return t(added ? "setup.service.added" : "setup.service.updated");
  return t(added ? "setup.table.added" : "setup.table.updated");
}

/** What an applied change did, in a sentence. */
export function summaryOf(call: ToolCall, cx: WordsContext): string {
  const { t, time, layout } = cx;
  if (isLayout(call)) return layout ? layoutSentence(layout) : t("assistant.card.nothingChanges");
  const kind = changeKind(call);
  const result = resultReservation(call);
  switch (kind) {
    case "move":
    case "modify":
      return editSentence(call, cx);
    case "create": {
      const at = result?.time ?? text(call.input.time);
      return at ? t("assistant.done.created", { time: time(at) }) : t("assistant.done.applied");
    }
    case "walkIn":
      return result?.tables.length ? t("assistant.done.walkInAt", { tables: result.tables.join(", ") }) : t("assistant.done.walkIn");
    case "waitlistSeat":
      return result?.tables.length
        ? t("assistant.done.waitlistSeatedAt", { tables: result.tables.join(", ") })
        : t("assistant.done.waitlistSeated");
    case "hoursSave":
    case "tableSave":
      return savedSentence(call, t);
    case "tablesAdd":
      return t("assistant.done.tablesAdded", { count: tablesAsked(call).length });
    case "replace":
      return t("assistant.done.replaced", { count: Array.isArray(call.output?.rows) ? call.output.rows.length : partiesAsked(call).length });
    // The app's general tool has no words of its own for what it did: the assistant's sentence says it.
    case "appChange":
    case "appRemove":
      return text(call.input.summary) ?? t("assistant.done.applied");
    default:
      return t(DONE[kind] ?? "assistant.done.applied", { count: changedCount(call) });
  }
}

/** What the person should know about a change that is in place, when there is something. */
export function afterwardsOf(call: ToolCall, t: Translate): string | undefined {
  const back = undoneIds(call).length;
  if (back > 0) return t("assistant.undoSome", { done: back, total: changedCount(call) });
  const refused = refusedOnes(call);
  if (refused.length > 0) {
    const named = [...new Set(refused.map((row) => row.name ?? t("assistant.value.unnamed")))].join(", ");
    return t("assistant.card.someRefused", { count: refused.length, names: named });
  }
  const left = count(call.output?.reservationsStillBooked);
  if (left) return t("assistant.card.stillBooked", { count: left });
  const final = FINAL_NOTE[changeKind(call)];
  return final && t(final);
}

/** Why the server did not make the change. */
export function refusalOf(call: ToolCall, t: Translate): string {
  if (isLayout(call)) return layoutRefusal(call.output ?? {}, true);
  const code = text(call.output?.code);
  const holding = count(call.output?.reservations);
  const next = text(call.output?.nextDate);
  if (code === "table_in_use" && holding && next) return t("setup.tables.inUse", { count: holding, date: shortDate(next) });
  const own = code && REFUSED[code];
  return own ? t(own) : (code && apiErrorText(code)) || t("assistant.card.failed");
}

/** Who a settled change was about, from the first place that names someone. */
export function whoOf(call: ToolCall, snapshot: Reservation | undefined, subject: string | undefined): string | undefined {
  return (
    snapshot?.guest.name ??
    resultReservation(call)?.guestName ??
    text(record(call.output?.entry).guestName) ??
    text(call.input.guestName) ??
    text(record(call.output?.now).name) ??
    text(record(call.output?.before).name) ??
    subject
  );
}
