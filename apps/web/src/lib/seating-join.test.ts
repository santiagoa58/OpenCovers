import { describe, expect, it } from "vitest";
import { EMPTY_PLAN, type NewParty, planRows } from "./seating-draft";
import { joinableWith, joinParties, separateParty, separateShared } from "./seating-join";

const party = (clientId: string, name: string, partySize: number, extra: Partial<NewParty> = {}): NewParty => ({
  clientId,
  name,
  time: "20:00",
  partySize,
  tables: [],
  ...extra,
});
const ana = party("a", "Ana P.", 1, { note: "Room 12" });
const luis = party("l", "Luis R.", 2, { stay: 150 });
const marta = party("m", "Marta S.", 1, { note: "Room 30" });

describe("joining parties into one", () => {
  it("makes one party of everybody's guests, named after all of them, and separating gives each back as it was", () => {
    const plan = { ...EMPTY_PLAN, added: [ana, luis, marta] };
    const joined = joinParties(plan, ["a", "l", "m"], ["t4"]);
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
    const two = joinParties({ ...EMPTY_PLAN, added: [ana, luis, marta] }, ["a", "l"], ["t1"]);
    const three = joinParties(two, ["joined-a", "m"], ["t1"]);
    expect(three.added[0]?.members?.map((member) => member.clientId)).toEqual(["a", "l", "m"]);
    expect(separateParty(three, "joined-a").added).toEqual([ana, luis, marta]);
  });

  it("takes apart what the plan joined when the seating rules change, and keeps what the person joined", () => {
    const pedro = party("p", "Pedro T.", 1);
    const start = { ...EMPTY_PLAN, added: [ana, marta, luis, pedro] };
    const plan = joinParties(joinParties(start, ["a", "m"], ["t1"]), ["l", "p"], ["t2"], true);
    const after = separateShared(plan);
    expect(after.added.map((one) => one.clientId)).toEqual(["a", "m", "joined-l"]);
    expect(after.added.slice(0, 2)).toEqual([ana, marta]);
    // One more joined by the plan to a party the person made stays with it.
    const grown = joinParties({ ...after, added: [...after.added] }, ["joined-l", "a"], ["t2"]);
    expect(separateShared(grown).added.map((one) => one.clientId)).toEqual(["joined-l", "m"]);
  });

  it("joins only new parties of one time", () => {
    const plan = { ...EMPTY_PLAN, added: [ana, party("x", "Xavi", 1, { time: "20:30" })] };
    expect(joinParties(plan, ["a", "x"], ["t1"])).toBe(plan);
    expect(joinParties(plan, ["a", "stored-id"], ["t1"])).toBe(plan);
  });

  it("cuts a name past what a reservation holds, and keeps everybody in the list", () => {
    const many = Array.from({ length: 30 }, (_, i) => party(`p${i}`, `Guest number ${i}`, 1));
    const joined = joinParties({ ...EMPTY_PLAN, added: many }, many.map((one) => one.clientId), []);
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
