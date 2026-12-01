import type { Reservation, SeatingPlanChange, Table } from "@/lib/api";
import { planningConflicts } from "@/lib/planning-conflicts";

export type Draft = Record<string, { original: Reservation; partySize: number; tables: string[] }>;

export function activeReservations(rows: Reservation[]): Reservation[] {
  return rows.filter(r => r.status === "booked" || r.status === "seated");
}

function sameTables(a: string[], b: string[]): boolean {
  return a.length === b.length && [...a].sort().every((id, i) => id === [...b].sort()[i]);
}

export function editDraft(draft: Draft, row: Reservation, patch: { partySize?: number; tables?: string[] }): Draft {
  const original = draft[row.id]?.original ?? row;
  const current = draft[row.id] ?? { original, partySize: row.partySize, tables: row.tables ?? [] };
  const next = { ...current, ...patch };
  const result = { ...draft };
  if (next.partySize === original.partySize && sameTables(next.tables, original.tables ?? [])) {
    delete result[row.id];
  } else {
    result[row.id] = next;
  }
  return result;
}

export function draftChanges(draft: Draft): SeatingPlanChange[] {
  return Object.values(draft).map(({ original, partySize, tables }) => ({
    id: original.id, expectedVersion: original.version, partySize, tables,
  }));
}

export function projectDraft(live: Reservation[], draft: Draft): Reservation[] {
  const result = activeReservations(live).filter(r => !draft[r.id]);
  for (const { original, partySize, tables } of Object.values(draft)) {
    result.push({ ...original, partySize, tables });
  }
  return result.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.id.localeCompare(b.id));
}

export function staleDraft(live: Reservation[], draft: Draft): boolean {
  const versions = new Map(activeReservations(live).map(r => [r.id, r.version]));
  return Object.values(draft).some(({ original }) => versions.get(original.id) !== original.version);
}

export type DraftIssue =
  | { type: "unassigned" | "invalidGuests" | "missingTable" | "duration"; id: string }
  | { type: "tooSmall"; id: string; seats: number }
  | { type: "overlap"; id: string; otherId: string; tableId: string };

export function draftIssues(rows: Reservation[], tables: Table[], draft: Draft): DraftIssue[] {
  const catalog = new Map(tables.map(t => [t.id, t.seats]));
  const issues: DraftIssue[] = [];
  for (const row of rows) {
    if (!draft[row.id]) continue;
    const assigned = row.tables ?? [];
    if (!Number.isInteger(row.partySize) || row.partySize < 1) issues.push({ type: "invalidGuests", id: row.id });
    if (!assigned.length) issues.push({ type: "unassigned", id: row.id });
    else if (assigned.some(id => !catalog.has(id))) issues.push({ type: "missingTable", id: row.id });
    else {
      const seats = assigned.reduce((sum, id) => sum + (catalog.get(id) ?? 0), 0);
      if (seats < row.partySize) issues.push({ type: "tooSmall", id: row.id, seats });
    }
    if (!row.durationMinutes || row.durationMinutes <= 0) issues.push({ type: "duration", id: row.id });
  }
  for (const conflict of planningConflicts(rows, tables, undefined)) {
    const { earlier, later, tableId } = conflict;
    if (!draft[earlier.id] && !draft[later.id]) continue;
    issues.push({ type: "overlap", id: earlier.id, otherId: later.id, tableId });
    issues.push({ type: "overlap", id: later.id, otherId: earlier.id, tableId });
  }
  return issues;
}
