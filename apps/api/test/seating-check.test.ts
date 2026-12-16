import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { tables } from "../src/db/schema";
import { addDays } from "../src/lib/time";
import { saturdayAhead } from "./dates";
import type { PartyName, PlanAnswer, PlanFix, ReservationBody } from "./api-body";
import { seatingVenue } from "./seating-helpers";
import { at } from "./clock";

const DATE = saturdayAhead();
const kinds = (answer: PlanAnswer) => answer.problems.map((p) => p.kind);
const tablesOf = (answer: PlanAnswer, ref: string) => answer.parties.find((p) => (p.id ?? p.clientId) === ref)?.tables;

beforeAll(async () => {
  await migrateDb();
  await db.execute(
    sql`TRUNCATE TABLE sent_emails, waitlist, events, tombstones, idempotency_keys, table_allocations, reservations, grants, api_keys, services, tables, venues RESTART IDENTITY CASCADE`,
  );
});

describe("the request", () => {
  it("is strict, needs the write role and a venue of the caller", async () => {
    const v = await seatingVenue("chk", [{ id: "t1", seats: 2 }]);
    for (const body of [
      null,
      {},
      { date: "2026-02-30", parties: [] },
      { date: DATE, parties: [{ clientId: "a", time: "25:00", partySize: 2 }] },
      { date: DATE, parties: [{ clientId: "a", time: "20:00", partySize: 0 }] },
      { date: DATE, parties: [{ clientId: "a", time: "20:00", partySize: 2, name: "Ruiz" }] },
      { date: DATE, parties: [{ clientId: "a", time: "20:00", partySize: 2 }, { clientId: "a", time: "20:00", partySize: 2 }] },
      { date: DATE, seatFirst: "friends", parties: [] },
    ]) {
      expect(await v.check(body), JSON.stringify(body)).toMatchObject({ status: 400, body: { code: "invalid_request" } });
    }
    expect((await v.send("/seating-plan/check", { date: DATE, parties: [] }, "k", `read-${v.id}`)).status).toBe(403);
  });

  it("writes nothing", async () => {
    const v = await seatingVenue("chk", [{ id: "t1", seats: 4 }]);
    const stored = await v.book({ date: DATE, time: "20:00", partySize: 2 });
    await v.check({ date: DATE, mode: "suggest", parties: [{ clientId: "a", time: "20:00", partySize: 4 }, { id: stored.id, expectedVersion: 1, partySize: 3 }] });
    expect(await v.read(stored.id)).toMatchObject({ version: 1, partySize: 2 });
    const counts = await db.execute(sql`select (select count(*) from events where venue_id = ${v.id})::int events, (select count(*) from reservations where venue_id = ${v.id})::int reservations`);
    expect(counts.rows[0]).toEqual({ events: 1, reservations: 1 });
  });
});

describe("problems and fixes", () => {
  it("finds nothing wrong with a stored day, and sums it up", async () => {
    const v = await seatingVenue("chk", [{ id: "t1", seats: 4 }, { id: "t2", seats: 2 }]);
    await v.book({ date: DATE, time: "20:00", partySize: 3 });
    await v.book({ date: DATE, time: "21:00", partySize: 2 });
    const { body } = await v.check({ date: DATE, parties: [] });
    expect(body).toMatchObject({ problems: [], suggestion: null, summary: { parties: 2, guests: 5, busiest: { time: "21:00", guests: 5, seats: 6 } } });
  });

  it("offers another table first, and another time last", async () => {
    const v = await seatingVenue("chk", [{ id: "t1", seats: 4 }, { id: "t2", seats: 4 }]);
    await v.book({ date: DATE, time: "20:00", partySize: 4, tables: ["t1"] });
    const { body } = await v.check({ date: DATE, parties: [{ clientId: "ruiz", time: "20:00", partySize: 4 }] });
    expect(body.problems).toHaveLength(1);
    expect(body.problems[0]).toMatchObject({ kind: "no_table", parties: [{ clientId: "ruiz" }] });
    expect(body.problems[0].fixes[0]).toEqual({ kind: "table", edits: [{ clientId: "ruiz", tables: ["t2"] }] });
    expect(body.problems[0].fixes.at(-1)?.kind).toBe("time");
  });

  it("joins free tables when no single one is large enough", async () => {
    const v = await seatingVenue("chk", [{ id: "t3", seats: 2 }, { id: "t4", seats: 2 }]);
    const { body } = await v.check({ date: DATE, parties: [{ clientId: "ruiz", time: "20:00", partySize: 4 }] });
    expect(body.problems[0].fixes[0]).toEqual({ kind: "join", edits: [{ clientId: "ruiz", tables: ["t3", "t4"] }] });
  });

  it("moves one other party, never a pinned or a seated one", async () => {
    const v = await seatingVenue("chk", [{ id: "t2", seats: 2 }, { id: "t5", seats: 4 }]);
    const lee = await v.book({ date: DATE, time: "20:00", partySize: 2, tables: ["t5"] });
    const ruiz = { clientId: "ruiz", time: "20:00", partySize: 4 };
    const { body } = await v.check({ date: DATE, parties: [ruiz] });
    expect(body.problems[0].fixes[0]).toEqual({ kind: "move", edits: [{ id: lee.id, tables: ["t2"] }, { clientId: "ruiz", tables: ["t5"] }] });
    const pinned = await v.check({ date: DATE, parties: [ruiz, { id: lee.id, expectedVersion: 1, pinned: true }] });
    expect(pinned.body.problems[0].fixes.map((f) => f.kind)).not.toContain("move");
    // A party is seated on its own day.
    await at(`${DATE}T12:00:00Z`, () => v.send(`/reservations/${lee.id}/status`, { status: "seated" }));
    const seated = await v.check({ date: DATE, parties: [ruiz] });
    expect(seated.body.problems[0].fixes.map((f) => f.kind)).not.toContain("move");
  });

  it("names the exact stay that makes a party fit, and asks nobody for more than half of theirs", async () => {
    const v = await seatingVenue("chk", [{ id: "t6", seats: 6 }]);
    const okafor = await v.book({ date: DATE, time: "19:30", partySize: 6 });
    const late = await v.check({ date: DATE, parties: [{ clientId: "ruiz", time: "21:15", partySize: 4, tables: ["t6"] }] });
    expect(late.body.problems[0]).toMatchObject({ kind: "table_clash", tables: ["t6"], from: "21:15", to: "21:30" });
    expect(late.body.problems[0].fixes.find((f) => f.kind === "stay")).toEqual({ kind: "stay", edits: [{ id: okafor.id, durationMinutes: 105 }] });
    const soon = await v.check({ date: DATE, parties: [{ clientId: "ruiz", time: "20:15", partySize: 4, tables: ["t6"] }] });
    expect(soon.body.problems[0].fixes.map((f) => f.kind)).not.toContain("stay");
  });

  it("reports each party that has to give way once, however many sit at one table", async () => {
    const v = await seatingVenue("chk", [{ id: "t1", seats: 4 }]);
    const parties = Array.from({ length: 200 }, (_, i) => ({ clientId: `p${i}`, time: "20:00", partySize: 2, tables: ["t1"] }));
    const started = performance.now();
    const { status, body } = await v.check({ date: DATE, parties });
    expect(status).toBe(200);
    // All but one have to move. Told pair by pair this was almost twenty thousand problems.
    expect(body.problems).toHaveLength(199);
    expect(new Set(body.problems.map((p) => p.parties[0].clientId)).size).toBe(199);
    expect(JSON.stringify(body).length).toBeLessThan(1_000_000);
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  it("offers the nearest earlier and later times", async () => {
    const v = await seatingVenue("chk", [{ id: "t1", seats: 4 }], { turnTimes: [{ upTo: 20, minutes: 60 }] });
    await v.book({ date: DATE, time: "20:30", partySize: 4 });
    const { body } = await v.check({ date: DATE, parties: [{ clientId: "ruiz", time: "20:45", partySize: 4 }] });
    const times = body.problems[0].fixes.filter((f) => f.kind === "time").map((f) => f.edits[0].time);
    expect(times).toEqual(["19:30", "21:30"]);
  });

  it("says when the whole room is short of seats", async () => {
    const v = await seatingVenue("chk", [{ id: "t1", seats: 4 }]);
    await v.book({ date: DATE, time: "20:00", partySize: 4 });
    const { body } = await v.check({ date: DATE, parties: [{ clientId: "ruiz", time: "20:30", partySize: 2 }] });
    expect(body.problems[0]).toMatchObject({ kind: "not_enough_seats", time: "20:30", guests: 6, seats: 4 });
  });

  it("names a table that is too small, one that is gone and a time the venue does not take", async () => {
    const v = await seatingVenue("chk", [{ id: "t2", seats: 2 }, { id: "t8", seats: 8 }]);
    const { body } = await v.check({
      date: DATE,
      parties: [
        { clientId: "a", time: "19:00", partySize: 4, tables: ["t2"] },
        { clientId: "b", time: "19:15", partySize: 2, tables: ["t9"] },
        { clientId: "c", time: "23:30", partySize: 2, tables: ["t2"] },
      ],
    });
    expect(body.problems).toMatchObject([
      { kind: "table_too_small", tables: ["t2"], seats: 2, guests: 4 },
      { kind: "table_removed", tables: ["t9"] },
      { kind: "not_bookable", reason: { code: "outside_hours", details: { rule: "hours" } } },
    ]);
    expect(body.problems[2].fixes.map((f) => f.kind)).toEqual(["time"]);
  });

  it("marks a party a colleague changed or cancelled", async () => {
    const v = await seatingVenue("chk", [{ id: "t1", seats: 4 }, { id: "t2", seats: 4 }]);
    const a = await v.book({ date: DATE, time: "20:00", partySize: 2 });
    const b = await v.book({ date: DATE, time: "20:00", partySize: 2 });
    await v.send(`/reservations/${a.id}/modify`, { partySize: 3 });
    await v.send(`/reservations/${b.id}/cancel`, {});
    const { body } = await v.check({ date: DATE, parties: [{ id: a.id, expectedVersion: 1 }, { id: b.id, expectedVersion: 1 }] });
    expect(body.problems.map((p) => [p.kind, p.parties[0].id]).sort()).toEqual([["reservation_changed", a.id], ["reservation_changed", b.id]].sort());
  });

  it("sees the party from the night before that still holds a table", async () => {
    const v = await seatingVenue("chk", [{ id: "t1", seats: 4 }], { turnTimes: [{ upTo: 20, minutes: 180 }] });
    await v.send("/reservations", { date: addDays(DATE, -1), time: "22:45", partySize: 4 });
    // Another service opens just after midnight on the day of the plan.
    const { services } = await import("../src/db/schema");
    await db.insert(services).values([{ venueId: v.id, name: "late", openStart: "00:30", openEnd: "04:00" }]);
    const { body } = await v.check({ date: DATE, parties: [{ clientId: "ruiz", time: "01:00", partySize: 2, tables: ["t1"] }] });
    expect(body.problems[0]).toMatchObject({ kind: "table_held", tables: ["t1"], from: "22:45", to: "01:45" });
    expect(body.problems[0].fixes[0]).toMatchObject({ kind: "time", edits: [{ time: "01:45" }] });
  });

  it("accepts parties without a table up to the overbooking allowance, and an old one the plan did not touch", async () => {
    const v = await seatingVenue("chk", [{ id: "t1", seats: 4 }], { overbookingCeiling: 5 });
    await v.book({ date: DATE, time: "20:00", partySize: 4 });
    const old = await v.book({ date: DATE, time: "20:00", partySize: 3 });
    expect(tablesOf((await v.check({ date: DATE, parties: [] })).body, old.id)).toEqual([]);
    const within = await v.check({ date: DATE, parties: [{ clientId: "ruiz", time: "20:30", partySize: 2 }] });
    expect(within.body.problems).toEqual([]);
    expect(within.body.parties.at(-1)?.overbooking).toEqual({ guests: 5, ceiling: 5 });
    const over = await v.check({ date: DATE, parties: [{ clientId: "ruiz", time: "20:30", partySize: 3 }] });
    expect(over.body.problems.map((p) => p.parties[0])).toEqual([{ clientId: "ruiz" }]);
  });
});

describe("suggest", () => {
  it("keeps every visit as it is, and offers the one shorter visit that seats the whole list", async () => {
    const v = await seatingVenue("chk", [{ id: "t1", seats: 4 }, { id: "t2", seats: 4 }]);
    const parties = ["19:00", "19:00", "20:00", "20:00"].map((time, i) => ({ clientId: `p${i}`, time, partySize: 4 }));
    const { body } = await v.check({ date: DATE, mode: "suggest", parties });
    expect(body.parties.map((p) => p.durationMinutes)).toEqual([120, 120, 120, 120]);
    expect(body.parties.filter((p) => p.tables.length === 0)).toHaveLength(2);
    expect(body.suggestion?.shorterVisits).toEqual({ minutes: 60, shortened: 4, unseated: 0 });
    const shorter = parties.map((party) => ({ ...party, durationMinutes: 60 }));
    const after = (await v.check({ date: DATE, mode: "suggest", parties: shorter })).body;
    expect(after.parties.every((p) => p.tables.length === 1)).toBe(true);
    expect(after.suggestion?.shorterVisits).toBeNull();
  });

  it("seats the biggest group first at one table, never joins tables, and changes no time, stay or size", async () => {
    const v = await seatingVenue("chk", [{ id: "t1", seats: 4 }, { id: "t2", seats: 6 }]);
    const parties = [
      { clientId: "six", time: "20:00", partySize: 6 },
      { clientId: "eight", time: "20:00", partySize: 8 },
      { clientId: "four-a", time: "20:00", partySize: 4 },
      { clientId: "four-b", time: "20:00", partySize: 4 },
    ];
    const big = (await v.check({ date: DATE, mode: "suggest", parties })).body;
    expect(["eight", "six", "four-a", "four-b"].map((ref) => tablesOf(big, ref))).toEqual([[], ["t2"], ["t1"], []]);
    expect(big.parties.every((p) => p.time === "20:00" && p.durationMinutes === 120)).toBe(true);
    expect(big.suggestion).toMatchObject({ complete: true });
  });
});

/** Repeatable "random" numbers, so a failure can be run again. */
function sequence(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * below);
  };
}

/** A party of a plan as it is sent: a stored one by `id` with the version it was read at, a new one by `clientId`. */
interface PlanEntry extends PartyName {
  expectedVersion?: number;
  tables?: string[];
  partySize?: number;
  time?: string;
  durationMinutes?: number;
  pinned?: boolean;
}

const ref = (party: PartyName) => party.id ?? party.clientId;
function edited(plan: PlanEntry[], edits: PlanFix["edits"], stored: ReservationBody[]): PlanEntry[] {
  const next = plan.map((party) => ({ ...party }));
  for (const { id, clientId, ...edit } of edits) {
    const at = next.findIndex((party) => ref(party) === (id ?? clientId));
    if (at >= 0) Object.assign(next[at], edit);
    else next.push({ id, expectedVersion: stored.find((r) => r.id === id)?.version, ...edit });
  }
  return next;
}

type Next = ReturnType<typeof sequence>;
type Venue = Awaited<ReturnType<typeof seatingVenue>>;
type Room = { id: string; seats: number; zone: string }[];

const randomRoom = (next: Next): Room => Array.from({ length: 3 + next(3) }, (_, i) => ({ id: `t${i}`, seats: 2 + 2 * next(3), zone: next(3) ? "main" : "bar" }));
const randomTime = (next: Next) => `${19 + next(4)}:${["00", "15", "30", "45"][next(4)]}`;

async function bookRandomParties(v: Venue, next: Next): Promise<ReservationBody[]> {
  const stored: ReservationBody[] = [];
  for (let i = 0; i < 5; i++) {
    const res = await v.send<ReservationBody>("/reservations", { date: DATE, time: randomTime(next), partySize: 1 + next(6), zone: next(4) ? undefined : "main" });
    if (res.status === 200) stored.push(res.body);
  }
  return stored;
}

/** A plan that edits some of the stored parties at random and adds a few new ones. */
function randomPlan(stored: ReservationBody[], room: Room, next: Next): PlanEntry[] {
  const plan: PlanEntry[] = stored.filter(() => next(2)).map((r) => ({
    id: r.id,
    expectedVersion: r.version,
    ...(next(2) ? { tables: [room[next(room.length)].id] } : {}),
    ...(next(3) ? {} : { partySize: 1 + next(7) }),
    ...(next(3) ? {} : { time: randomTime(next) }),
    ...(next(3) ? {} : { durationMinutes: 60 + 30 * next(4) }),
    ...(next(4) ? {} : { pinned: true }),
  }));
  for (let i = 0; i < 1 + next(3); i++) {
    plan.push({ clientId: `new-${i}`, time: randomTime(next), partySize: 1 + next(7), tables: next(2) ? [room[next(room.length)].id] : [] });
  }
  return plan;
}

/** Every fix a problem offers must settle that problem and leave fewer problems than before. Answers how many were tried. */
async function expectFixesSettle(v: Venue, { round, plan, stored, body }: { round: number; plan: PlanEntry[]; stored: ReservationBody[]; body: PlanAnswer }): Promise<number> {
  let fixesTried = 0;
  for (const problem of body.problems) {
    // Every way that keeps each visit whole comes before a shorter stay.
    const order = problem.fixes.map((f) => ["table", "move", "join", "time", "stay"].indexOf(f.kind));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const fix of problem.fixes) {
      fixesTried++;
      const after = (await v.check({ date: DATE, parties: edited(plan, fix.edits, stored) })).body;
      const label = JSON.stringify({ round, problem, fix, after: after.problems });
      const people = JSON.stringify(problem.parties);
      expect(after.problems.some((p) => p.kind === problem.kind && JSON.stringify(p.parties) === people), label).toBe(false);
      expect(after.problems.length, label).toBeLessThan(body.problems.length);
    }
  }
  return fixesTried;
}

const summary = (parties: PlanAnswer["parties"]) => parties.map((p) => [p.time, p.partySize, p.durationMinutes, p.tables.join()].join(" ")).sort();

/** Take the first fix of what is left, until the plan is clean or stuck: a clean one must apply. Answers whether it did. */
async function settleAndApply(v: Venue, { round, plan: start, stored }: { round: number; plan: PlanEntry[]; stored: ReservationBody[] }): Promise<boolean> {
  let plan = start;
  for (let step = 0; step < 10; step++) {
    const now = (await v.check({ date: DATE, parties: plan })).body;
    const fix = now.problems.flatMap((p) => p.fixes)[0];
    if (now.problems.length > 0 && fix) {
      plan = edited(plan, fix.edits, stored);
      continue;
    }
    if (now.problems.length > 0) return false;
    const answer = await v.apply({
      date: DATE,
      changes: plan.filter((p) => p.id).map(({ pinned: _, ...p }) => p),
      create: plan.filter((p) => p.clientId).map(({ pinned: _, ...p }) => p),
    });
    expect(answer, JSON.stringify({ round, plan })).toMatchObject({ status: 200 });
    const after = (await v.check({ date: DATE, parties: [] })).body;
    expect(summary(after.parties)).toEqual(summary(now.parties));
    return true;
  }
  return false;
}

describe("on days of every kind", () => {
  it("offers only fixes that settle the problem, and passes only plans that apply", async () => {
    const next = sequence(5);
    let fixesTried = 0;
    let applied = 0;
    for (let round = 0; round < 25; round++) {
      const room = randomRoom(next);
      const v = await seatingVenue("day", room, { overbookingCeiling: next(3) === 0 ? 4 : 0 });
      const stored = await bookRandomParties(v, next);
      let plan = randomPlan(stored, room, next);
      const { body } = await v.check({ date: DATE, parties: plan });
      fixesTried += await expectFixesSettle(v, { round, plan, stored, body });
      // Suggest, then settle what is left.
      const suggestion = (await v.check({ date: DATE, mode: "suggest", parties: plan })).body;
      plan = edited(plan, suggestion.parties.filter((p) => p.moved).map((p) => ({ ...(p.id ? { id: p.id } : { clientId: p.clientId }), tables: p.tables })), stored);
      if (await settleAndApply(v, { round, plan, stored })) applied++;
    }
    expect(fixesTried).toBeGreaterThan(60);
    // Fewer days settle than when the suggestion joined tables by itself: a party no table seats now waits for a person.
    expect(applied).toBeGreaterThan(8);
  });

  it("answers a full day of problems in under two seconds", async () => {
    const room = Array.from({ length: 60 }, (_, i) => ({ id: `t${i + 1}`, seats: [2, 2, 4, 4, 6, 8][i % 6] }));
    const v = await seatingVenue("day", []);
    await db.insert(tables).values(room.map((t) => ({ venueId: v.id, name: t.id, zone: "", ...t })));
    const parties = Array.from({ length: 300 }, (_, i) => ({ clientId: `p${i}`, time: `${19 + (i % 4)}:${["00", "15", "30", "45"][i % 4]}`, partySize: 1 + (i % 8), tables: i % 3 ? [`t${1 + (i % 60)}`] : [] }));
    for (const mode of ["check", "suggest"]) {
      const started = performance.now();
      const { body } = await v.check({ date: DATE, mode, parties });
      expect(kinds(body).length).toBeGreaterThan(100);
      expect(performance.now() - started, mode).toBeLessThan(2000);
    }
  });
});
