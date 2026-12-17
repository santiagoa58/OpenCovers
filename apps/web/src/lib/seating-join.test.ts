import { describe, expect, it } from "vitest";
import type { Reservation } from "./api";
import { applyRequest, EMPTY_PLAN, inverseRequest, type NewParty, type Plan, planRows } from "./seating-draft";
import { joinableWith, joinParties, separateParty, separateShared } from "./seating-join";

const party = (clientId: string, name: string, partySize: number, extra: Partial<NewParty> = {}): NewParty => ({
  clientId,
  name,
  time: "20:00",
  partySize,
  tables: [],
  ...extra,
});
/** A reservation that is already saved. */
const saved = (id: string, name: string, partySize: number, extra: Partial<Reservation> = {}) =>
  ({ id, version: 3, status: "booked", date: "2030-06-01", time: "20:00", partySize, durationMinutes: 120, tables: [`was-${id}`], guest: { name }, ...extra }) as Reservation;
const join = (plan: Plan, refs: string[], tables: string[], byHand = false, day: Reservation[] = []) =>
  joinParties(plan, planRows(plan, day, undefined), refs, tables, byHand);
const ana = party("a", "Ana P.", 1, { note: "Room 12" });
const luis = party("l", "Luis R.", 2, { stay: 150 });
const marta = party("m", "Marta S.", 1, { note: "Room 30" });

describe("joining parties into one", () => {
  it("makes one party of everybody's guests, named after all of them, and separating gives each back as it was", () => {
    const plan = { ...EMPTY_PLAN, added: [ana, luis, marta] };
    const joined = join(plan, ["a", "l", "m"], ["t4"]);
    expect(joined.added).toEqual([
      {
        clientId: "joined-a",
        name: "Ana P. · Luis R. · Marta S.",
        note: "Room 12 · Room 30",
        time: "20:00",
        partySize: 4,
        stay: 150,
        tables: ["t4"],
        members: [
          { clientId: "a", name: "Ana P.", time: "20:00", partySize: 1, note: "Room 12" },
          { clientId: "l", name: "Luis R.", time: "20:00", partySize: 2, stay: 150 },
          { clientId: "m", name: "Marta S.", time: "20:00", partySize: 1, note: "Room 30" },
        ],
      },
    ]);
    expect(separateParty(joined, "joined-a").added).toEqual([ana, luis, marta]);
  });

  it("joins a joined party with one more as one list of people", () => {
    const two = join({ ...EMPTY_PLAN, added: [ana, luis, marta] }, ["a", "l"], ["t1"]);
    const three = join(two, ["joined-a", "m"], ["t1"]);
    expect(three.added[0]?.members?.map((member) => member.clientId)).toEqual(["a", "l", "m"]);
    expect(separateParty(three, "joined-a").added).toEqual([ana, luis, marta]);
  });

  it("takes apart what the plan joined when the seating rules change, and keeps what the person joined", () => {
    const pedro = party("p", "Pedro T.", 1);
    const start = { ...EMPTY_PLAN, added: [ana, marta, luis, pedro] };
    const plan = join(join(start, ["a", "m"], ["t1"]), ["l", "p"], ["t2"], true);
    const after = separateShared(plan);
    expect(after.added.map((one) => one.clientId)).toEqual(["a", "m", "joined-l"]);
    expect(after.added.slice(0, 2)).toEqual([ana, marta]);
    // One more joined by the plan to a party the person made stays with it.
    const grown = join({ ...after, added: [...after.added] }, ["joined-l", "a"], ["t2"]);
    expect(separateShared(grown).added.map((one) => one.clientId)).toEqual(["joined-l", "m"]);
  });

  it("joins a saved reservation like a new party: saving replaces it, and Undo books it again as it was", () => {
    const day = [saved("r1", "Rosa", 1), saved("r2", "Seated", 1, { status: "seated" }), saved("r3", "Written to", 1, { guest: { name: "W", contact: "w@example.com" } })];
    const plan = join({ edits: { r1: { version: 3, tables: ["t9"] } }, added: [ana] }, ["a", "r1"], ["t4"], false, day);
    expect(plan.edits).toEqual({});
    expect(plan.added).toMatchObject([{ clientId: "joined-a", name: "Ana P. · Rosa", partySize: 2, tables: ["t4"] }]);
    const rows = planRows(plan, day, undefined);
    expect(rows.map((row) => row.ref)).toEqual(["joined-a", "r2", "r3"]);
    const sent = applyRequest(plan, rows, "2030-06-01");
    expect(sent.cancel).toEqual([{ id: "r1", expectedVersion: 3 }]);
    expect(sent.create).toMatchObject([{ clientId: "joined-a", partySize: 2, tables: ["t4"] }]);
    const back = inverseRequest(rows, "2030-06-01", { changed: [], created: [{ id: "new", version: 1 }] });
    expect(back.cancel).toEqual([{ id: "new", expectedVersion: 1 }]);
    expect(back.create).toEqual([{ clientId: "again-r1", time: "20:00", partySize: 1, durationMinutes: 120, tables: ["was-r1"], guest: { name: "Rosa" } }]);
    // Taken apart, the saved one is on the day again as it is saved.
    const apart = separateParty(plan, "joined-a");
    expect(apart.added).toEqual([ana]);
    expect(planRows(apart, day, undefined).map((row) => row.ref)).toContain("r1");
    // Somebody at their table, or somebody who is written to, keeps a reservation of their own.
    const alone = { ...EMPTY_PLAN, added: [ana] };
    expect(join(alone, ["a", "r2"], ["t4"], false, day)).toBe(alone);
    expect(join(alone, ["a", "r3"], ["t4"], false, day)).toBe(alone);
  });

  it("joins only parties of one time", () => {
    const plan = { ...EMPTY_PLAN, added: [ana, party("x", "Xavi", 1, { time: "20:30" })] };
    expect(join(plan, ["a", "x"], ["t1"])).toBe(plan);
    expect(join(plan, ["a", "stored-id"], ["t1"])).toBe(plan);
  });

  it("cuts a name past what a reservation holds, and keeps everybody in the list", () => {
    const many = Array.from({ length: 30 }, (_, i) => party(`p${i}`, `Guest number ${i}`, 1));
    const joined = join({ ...EMPTY_PLAN, added: many }, many.map((one) => one.clientId), []);
    expect(joined.added[0]?.name).toHaveLength(200);
    expect(joined.added[0]?.name.endsWith("…")).toBe(true);
    expect(joined.added[0]?.members).toHaveLength(30);
  });

  it("offers by hand only new parties of the same time, nobody written to, and nobody kept apart", () => {
    const plan = { ...EMPTY_PLAN, added: [ana, luis, marta, party("e", "Eva", 2, { contact: "eva@example.com" }), party("x", "Xavi", 1, { time: "21:00" })] };
    const rows = planRows(plan, [], undefined);
    const of = (ref: string) => rows.find((row) => row.ref === ref) ?? rows[0];
    const apart = (a: string, b: string) => [a, b].sort().join() === "a,m";
    expect(joinableWith(of("a"), rows, apart).map((row) => row.ref)).toEqual(["l"]);
    expect(joinableWith(of("e"), rows, apart)).toEqual([]);
  });
});
