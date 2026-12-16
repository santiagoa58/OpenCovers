import type { MessageKey } from "@/i18n";
import type { Reservation } from "@/lib/api";

export function groupByService(reservations: Reservation[]) {
  const groups: { service: string; items: Reservation[] }[] = [];
  for (const r of reservations) {
    const group = groups.find((g) => g.service === r.service);
    if (group) group.items.push(r);
    else groups.push({ service: r.service, items: [r] });
  }
  return groups;
}

export type FilterId = "all" | "arriving" | "seated" | "finished" | "needsTable";

export const FILTERS: { id: FilterId; labelKey: MessageKey }[] = [
  { id: "all", labelKey: "agenda.filter.all" },
  { id: "arriving", labelKey: "agenda.filter.arriving" },
  { id: "seated", labelKey: "agenda.filter.seated" },
  { id: "finished", labelKey: "agenda.filter.finished" },
  { id: "needsTable", labelKey: "agenda.stat.needsTable" },
];

const FILTER_STATUS: Partial<Record<FilterId, string>> = { arriving: "booked", seated: "seated", finished: "attended" };

export const isActive = (r: Reservation) => ["booked", "seated", "attended"].includes(r.status);

export const withoutTable = (r: Reservation) => ["booked", "seated"].includes(r.status) && (r.tables ?? []).length === 0;

/** The cancelled and the no-shows: they are not part of the day's counts. */
export const isGone = (r: Reservation) => r.status === "cancelled" || r.status === "no_show";

export function countByFilter(reservations: Reservation[], active: Reservation[], needTable: number): Record<FilterId, number> {
  const withStatus = (status: string) => reservations.filter((r) => r.status === status).length;
  return {
    all: active.length,
    arriving: withStatus("booked"),
    seated: withStatus("seated"),
    finished: withStatus("attended"),
    needsTable: needTable,
  };
}

export function matchesFilter(r: Reservation, filter: FilterId, needsTable: (r: Reservation) => boolean): boolean {
  if (filter === "needsTable") return needsTable(r);
  const status = FILTER_STATUS[filter];
  return status === undefined || r.status === status;
}

export function matchesWords(r: Reservation, words: string, tableNames: Map<string, string>): boolean {
  if (!words) return true;
  const haystack = [r.guest.name, r.guest.contact, ...(r.tables ?? []).map((id) => tableNames.get(id) ?? "")];
  return haystack.some((text) => text?.toLocaleLowerCase().includes(words));
}

/** Red when someone has no table at all, amber when only the floor layout changed under them. */
export function filterTone(id: FilterId, anyWithoutTable: boolean): "danger" | "warning" | undefined {
  if (id !== "needsTable") return undefined;
  return anyWithoutTable ? "danger" : "warning";
}
