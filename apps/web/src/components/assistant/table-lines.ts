import { currentLocale, type MessageKey, type Translate } from "@/i18n";
import { compactNames } from "@/lib/table-names";
import { text } from "./changes";

/** A table the assistant is asked to add, as it was sent. */
export interface AskedTable {
  name: string;
  seats: number;
  /** Absent when the call did not say. */
  zone?: string;
  shape?: string;
}

export function askedTables(values: Record<string, unknown>[]): AskedTable[] {
  return values.map((value) => ({
    name: text(value.name) ?? "",
    seats: Number(value.seats),
    zone: typeof value.zone === "string" ? value.zone.trim() : undefined,
    shape: text(value.shape),
  }));
}

/** The items in groups that share a key, in the order the keys first appear. */
function grouped<T>(items: T[], key: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups.values()];
}

/** One run of tables of one size (and shape): their names, and how many seats each has. */
function sizeLine(tables: AskedTable[], t: Translate): string {
  const [first] = tables;
  const params = { count: tables.length, names: compactNames(tables.map((table) => table.name)), seats: t("common.seats", { count: first?.seats ?? 0 }) };
  if (!first?.shape) return t("assistant.tables.group", params);
  const shape = t(`setup.table.shape.${first.shape}` as MessageKey).toLocaleLowerCase(currentLocale());
  return t("assistant.tables.groupShape", { ...params, shape });
}

/** One line for each area: its tables by name, then how many seats they have. */
export function areaLines(tables: AskedTable[], t: Translate): { label: string; after: string }[] {
  return grouped(tables, (table) => (table.zone ?? "").toLowerCase()).map((area) => ({
    label: area[0]?.zone || t("assistant.tables.noArea"),
    after: grouped(area, (table) => `${table.seats}|${table.shape ?? ""}`)
      .map((sized) => sizeLine(sized, t))
      .join("; "),
  }));
}
