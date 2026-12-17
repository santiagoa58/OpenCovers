import { sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { toTimestamp } from "../src/lib/time";
import type { PlanAnswer, ReservationBody } from "./api-body";
import { saturdayAhead } from "./dates";
import { seatingVenue } from "./seating-helpers";

/**
 * A plan made during service (C83, C84): parties that sit, have left, cancelled or did not come are facts. The
 * suggestion and the fixes never move, re-time or resize them, the tables a party sits at stay taken while it holds
 * them, and no way out offers an arrival time that has already passed.
 */

const DATE = saturdayAhead();
const clock = (time: string) => vi.setSystemTime(toTimestamp(DATE, time, "Europe/Madrid"));

beforeAll(async () => {
  await migrateDb();
  await db.execute(
    sql`TRUNCATE TABLE sent_emails, waitlist, events, tombstones, idempotency_keys, table_allocations, reservations, grants, api_keys, services, tables, venues RESTART IDENTITY CASCADE`,
  );
});
afterEach(() => vi.useRealTimers());

type Venue = Awaited<ReturnType<typeof seatingVenue>>;

async function setStatus(v: Venue, id: string, status: string) {
  const res = await v.send(`/reservations/${id}/status`, { status });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}

/**
 * Dinner at 20:30 on the day: one party sits at T1, one has eaten and left T2, one did not come to T3, one cancelled
 * T4, one booked at 20:00 for T5 has not come yet, and one is booked at 21:00 at T2.
 */
async function midService() {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock("12:00");
  const v = await seatingVenue("mid", [
    { id: "t1", seats: 4 }, { id: "t2", seats: 4 }, { id: "t3", seats: 4 }, { id: "t4", seats: 4 }, { id: "t5", seats: 4 }, { id: "t6", seats: 2 },
  ]);
  const at = (time: string, table: string, partySize = 4) => v.book({ date: DATE, time, partySize, tables: [table] });
  const seated = await at("19:00", "t1");
  const ended = await at("19:00", "t2");
  const noShow = await at("19:00", "t3");
  const cancelled = await at("19:30", "t4");
  const late = await at("20:00", "t5");
  const future = await at("21:00", "t2");
  clock("20:30");
  await setStatus(v, seated.id, "seated");
  await setStatus(v, ended.id, "seated");
  await setStatus(v, ended.id, "attended");
  await setStatus(v, noShow.id, "no_show");
  expect((await v.send(`/reservations/${cancelled.id}/cancel`, {})).status).toBe(200);
  const fixed = [seated, ended, noShow, cancelled].map((party) => party.id);
  const before = new Map<string, ReservationBody>();
  for (const id of fixed) before.set(id, await v.read(id));
  return { v, seated, ended, noShow, cancelled, late, future, fixed, before };
}

/** Five new parties of four at 20:45, more than the free tables seat. */
const newcomers = Array.from({ length: 5 }, (_, i) => ({ clientId: `n${i}`, time: "20:45", partySize: 4, durationMinutes: 120 }));

const spans = (answer: PlanAnswer) =>
  answer.parties.map((party) => {
    const [h, m] = party.time.split(":").map(Number);
    const start = h * 60 + m;
    return { ref: party.id ?? party.clientId, start, end: start + party.durationMinutes, tables: party.tables };
  });

describe("a plan made during service", () => {
  it("suggests tables around the parties that sit, and leaves out the ones that left, cancelled or did not come", async () => {
    const day = await midService();
    const { v, seated, late, future, fixed } = day;
    const answer = (await v.check({ date: DATE, mode: "suggest", parties: newcomers })).body;
    const byRef = new Map(answer.parties.map((party) => [party.id ?? party.clientId, party]));

    // Only the parties still to come or at their table are in the plan.
    expect(answer.parties.map((party) => party.id).filter(Boolean).sort()).toEqual([seated.id, late.id, future.id].sort());
    for (const id of fixed.filter((one) => one !== seated.id)) expect(byRef.has(id)).toBe(false);

    // The seated party is where it is, as it is.
    expect(byRef.get(seated.id)).toMatchObject({ time: "19:00", durationMinutes: 120, partySize: 4, tables: ["t1"], moved: false });
    // Every stored party keeps its time, stay and size; one that had a table still has one.
    for (const party of [late, future]) {
      expect(byRef.get(party.id)).toMatchObject({ time: party.time, durationMinutes: 120, partySize: 4 });
      expect(byRef.get(party.id)?.tables.length).toBe(1);
    }

    // T1 is taken until the seated party leaves at 21:00; no two parties share a table at once.
    const placed = spans(answer);
    for (const one of placed) {
      for (const other of placed) {
        if (one.ref === other.ref || !(one.start < other.end && other.start < one.end)) continue;
        expect(one.tables.filter((id) => other.tables.includes(id)), `${one.ref} and ${other.ref}`).toEqual([]);
      }
    }
    expect(placed.filter((one) => one.ref !== seated.id && one.tables.includes("t1") && one.start < 21 * 60)).toEqual([]);

    // The tables the others left are free again: T3 and T4 seat new parties, and T2 too once the 21:00 party moves to
    // T1, which is free when the seated party leaves. T6 is too small. Who is left is said.
    expect(byRef.get(future.id)?.tables).toEqual(["t1"]);
    const seatedNew = newcomers.filter((party) => byRef.get(party.clientId)?.tables.length);
    expect(seatedNew.map((party) => byRef.get(party.clientId)?.tables[0]).sort()).toEqual(["t2", "t3", "t4"]);
    expect(answer.suggestion?.leftOut.map((one) => ("clientId" in one ? one.clientId : one.id)).sort()).toEqual(
      newcomers.filter((party) => !byRef.get(party.clientId)?.tables.length).map((party) => party.clientId).sort(),
    );
  });

  it("saves the suggestion and leaves every party that sits, left, cancelled or did not come exactly as it was", async () => {
    const { v, fixed, before, late, future } = await midService();
    const answer = (await v.check({ date: DATE, mode: "suggest", parties: newcomers })).body;
    const tablesOf = (ref: string) => answer.parties.find((party) => (party.id ?? party.clientId) === ref)?.tables ?? [];
    const create = newcomers.filter((party) => tablesOf(party.clientId).length).map((party) => ({ ...party, tables: tablesOf(party.clientId) }));
    const changes = [late, future]
      .filter((party) => tablesOf(party.id).join() !== (party.tables ?? []).join())
      .map((party) => ({ id: party.id, expectedVersion: party.version, tables: tablesOf(party.id) }));
    expect((await v.check({ date: DATE, parties: [...create, ...changes] })).body.problems).toEqual([]);
    expect((await v.apply({ date: DATE, changes, create, cancel: [] })).status).toBe(200);
    for (const id of fixed) expect(await v.read(id)).toEqual(before.get(id));
  });

  it("refuses a plan that changes a party that left, cancelled or did not come, and keeps a seated party's table taken", async () => {
    const { v, seated, ended, noShow, cancelled, fixed, before } = await midService();
    for (const party of [ended, noShow, cancelled]) {
      const change = { id: party.id, expectedVersion: (before.get(party.id) as ReservationBody).version, tables: ["t6"] };
      expect((await v.check({ date: DATE, parties: [change] })).body.problems).toMatchObject([{ kind: "reservation_changed", parties: [{ id: party.id }] }]);
      expect(await v.apply({ date: DATE, changes: [change] })).toMatchObject({ status: 409, body: { code: "invalid_transition", details: { party: { id: party.id } } } });
    }
    // A new party put at the seated party's table is the one that gives way, and no way out moves the seated party.
    const intruder = { clientId: "x", time: "20:45", partySize: 2, durationMinutes: 60, tables: ["t1"] };
    const { problems } = (await v.check({ date: DATE, parties: [intruder] })).body;
    expect(problems).toMatchObject([{ kind: "table_clash", parties: [{ clientId: "x" }, { id: seated.id }] }]);
    expect(problems.flatMap((problem) => problem.fixes.flatMap((fix) => fix.edits)).filter((edit) => edit.id === seated.id)).toEqual([]);
    // And the database holds it: the plan is refused as a whole.
    expect(await v.apply({ date: DATE, create: [intruder] })).toMatchObject({ status: 409, body: { code: "slot_taken" } });
    for (const id of fixed) expect(await v.read(id)).toEqual(before.get(id));
  });

  it("never offers an arrival time that has already passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    clock("12:00");
    const v = await seatingVenue("mid", [{ id: "t1", seats: 4 }, { id: "t2", seats: 4 }]);
    const seated = await v.book({ date: DATE, time: "19:00", partySize: 4, tables: ["t1"] });
    await v.book({ date: DATE, time: "20:15", partySize: 4, tables: ["t2"] });
    clock("20:30");
    await setStatus(v, seated.id, "seated");
    // Both tables are held at 20:45. T2 was free from 19:00 to 20:15, which has passed; T1 is free from 21:00.
    const party = { clientId: "n", time: "20:45", partySize: 4, durationMinutes: 60, tables: [] };
    const { problems } = (await v.check({ date: DATE, parties: [party] })).body;
    const times = problems.flatMap((problem) => problem.fixes.filter((fix) => fix.kind === "time").flatMap((fix) => fix.edits.map((edit) => edit.time)));
    expect(times).toEqual(["21:00"]);
  });
});

describe("the person's instructions and the clock", () => {
  it("lets a party that sits past its time keep its table until now, and moves a later party off it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    clock("12:00");
    const v = await seatingVenue("over", [{ id: "t1", seats: 4 }, { id: "t2", seats: 4 }]);
    const seated = await v.book({ date: DATE, time: "19:00", partySize: 4, tables: ["t1"] });
    const next = await v.book({ date: DATE, time: "21:15", partySize: 4, tables: ["t1"] });
    clock("21:40");
    await setStatus(v, seated.id, "seated");
    const answer = (await v.check({ date: DATE, mode: "suggest", parties: [] })).body;
    const of = (id: string) => answer.parties.find((party) => party.id === id);
    // Its stay is still its own; it only holds T1 longer, so the party after it goes to T2.
    expect(of(seated.id)).toMatchObject({ tables: ["t1"], durationMinutes: 120, moved: false });
    expect(of(next.id)).toMatchObject({ tables: ["t2"], time: "21:15", moved: true });
    // A new party at T1 while it still sits is the one that gives way.
    const walkIn = { clientId: "w", time: "21:30", partySize: 2, durationMinutes: 60, tables: ["t1"] };
    const { problems } = (await v.check({ date: DATE, parties: [walkIn] })).body;
    expect(problems).toMatchObject([{ kind: "table_clash", parties: [{ clientId: "w" }, { id: seated.id }] }]);
  });

  it("never joins a booked party whose time has passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    clock("12:00");
    const v = await seatingVenue("late", [{ id: "t1", seats: 2 }, { id: "t2", seats: 2 }]);
    const one = await v.book({ date: DATE, time: "20:00", partySize: 1, tables: ["t1"] });
    const other = await v.book({ date: DATE, time: "20:00", partySize: 1, tables: ["t2"] });
    // A party of two at 20:00 fits only if the two people coming alone share a table.
    const plan = { date: DATE, mode: "suggest", rules: { shareUpTo: 1 }, parties: [{ clientId: "pair", time: "20:00", partySize: 2, durationMinutes: 120 }] };
    const joined = async () => (await v.check(plan)).body.parties.filter((party) => party.joined).map((party) => party.id);
    clock("19:30");
    expect((await joined()).sort()).toEqual([one.id, other.id].sort());
    clock("20:30");
    expect(await joined()).toEqual([]);
  });

  it("never shortens the stay of a party kept at its table for the sake of another", async () => {
    const v = await seatingVenue("pin", [{ id: "t1", seats: 4 }]);
    const kept = await v.book({ date: DATE, time: "19:00", partySize: 4, tables: ["t1"] });
    const late = { clientId: "n", time: "20:30", partySize: 4, durationMinutes: 120, tables: ["t1"] };
    const cuts = async (pinned: boolean) => {
      const { problems } = (await v.check({ date: DATE, parties: [late, { id: kept.id, expectedVersion: 1, pinned }] })).body;
      return problems.flatMap((problem) => problem.fixes.flatMap((fix) => fix.edits)).filter((edit) => edit.id === kept.id);
    };
    expect(await cuts(false)).toEqual([{ id: kept.id, durationMinutes: 90 }]);
    expect(await cuts(true)).toEqual([]);
  });

  it("offers only later times when the rules say so", async () => {
    const v = await seatingVenue("later", [{ id: "t1", seats: 4 }]);
    await v.book({ date: DATE, time: "20:00", partySize: 4, tables: ["t1"] });
    const party = { clientId: "n", time: "20:30", partySize: 4, durationMinutes: 60, tables: [] };
    const times = async (rules: Record<string, unknown>) => {
      const { problems } = (await v.check({ date: DATE, rules, parties: [party] })).body;
      return problems.flatMap((problem) => problem.fixes.filter((fix) => fix.kind === "time").flatMap((fix) => fix.edits.map((edit) => edit.time)));
    };
    expect(await times({})).toEqual(["19:00", "22:00"]);
    expect(await times({ otherTimes: "later" })).toEqual(["22:00"]);
  });
});
