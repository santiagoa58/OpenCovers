import { describe, expect, it } from "vitest";
import type { Reservation, Table } from "@/lib/api";
import { draftChanges, draftIssues, editDraft, projectDraft, staleDraft, type Draft } from "./seating-draft";

function reservation(id: string, table: string, overrides: Partial<Reservation> = {}): Reservation {
  return { id, venueId: "v1", date: "2026-11-21", time: "17:00", service: "dinner", partySize: 2, status: "booked",
    version: 1, bookedVia: "staff", durationMinutes: 90, guest: { name: id }, tables: [table], ...overrides };
}
const table = (id: string, seats: number): Table => ({ id, name: id, seats, zone: "", shape: "round", posX: 0, posY: 0, rotation: 0 });
const tables = [table("14", 2), table("50.1", 4), table("30", 6)];

describe("seating draft", () => {
  const a = reservation("A", "14");
  const b = reservation("B", "50.1");
  it("allows invalid intermediate changes, then resolves a swap without changing the source rows", () => {
    let draft = editDraft({}, a, { partySize: 3 });
    expect(draftIssues(projectDraft([a,b], draft), tables, draft).some(i => i.type === "tooSmall")).toBe(true);
    draft = editDraft(draft, a, { tables: ["50.1"] });
    expect(draftIssues(projectDraft([a,b], draft), tables, draft).filter(i => i.type === "overlap")).toHaveLength(2);
    draft = editDraft(draft, b, { tables: ["14"] });
    expect(draftIssues(projectDraft([a,b], draft), tables, draft)).toEqual([]);
    expect(draftChanges(draft)).toEqual([
      { id: "A", expectedVersion: 1, partySize: 3, tables: ["50.1"] },
      { id: "B", expectedVersion: 1, partySize: 2, tables: ["14"] },
    ]);
    expect(a.tables).toEqual(["14"]);
    expect(a.partySize).toBe(2);
  });
  it("uses actual stored duration, allows exact turnovers and checks adjacent dates", () => {
    const first = reservation("A", "14", { time: "23:30", durationMinutes: 60 });
    const next = reservation("B", "50.1", { date: "2026-11-22", time: "00:30" });
    const draft = editDraft({}, first, { tables: ["50.1"] });
    expect(draftIssues(projectDraft([first,next], draft), tables, draft)).toEqual([]);
    expect(draftIssues(projectDraft([first,{...next,time:"00:29"}], draft), tables, draft).some(i => i.type === "overlap")).toBe(true);
  });
  it("permits temporary unassignment but requires final capacity and detects stale versions", () => {
    let draft: Draft = editDraft({}, a, { tables: [] });
    expect(draftIssues(projectDraft([a,b], draft), tables, draft)).toContainEqual({ type: "unassigned", id: a.id });
    draft = editDraft(draft, a, { tables: ["30"], partySize: 6 });
    expect(draftIssues(projectDraft([a,b], draft), tables, draft)).toEqual([]);
    expect(staleDraft([{ ...a, version: 2 }, b], draft)).toBe(true);
    expect(staleDraft([a, { ...b, version: 2 }], draft)).toBe(false);
    expect(staleDraft([b], draft)).toBe(true);
    expect(editDraft(draft, a, { tables: ["14"], partySize: 2 })).toEqual({});
  });
});
