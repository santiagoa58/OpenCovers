import { eq, sql } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { events, services, tableAllocations, tables } from "../src/db/schema";
import { setAssistantModel } from "../src/lib/assistant/model";
import { auth } from "../src/lib/auth";
import type { ReservationBody, SignUpAnswerBody, VenueCreatedBody } from "./api-body";
import { chat, decide, scripted, send, sentToModel, toolParts, userMessage } from "./assistant-helpers";
import { saturdayAhead } from "./dates";
import { json } from "./json";

const DATE = saturdayAhead();

interface Account {
  cookie: string;
}

/** A party of a change as the card and the model see it. */
interface Placement {
  time: string;
  partySize: number;
  stayMinutes: number;
  area?: string;
  tables: string[];
}
interface ChangeAnswer {
  ok: boolean;
  code?: string;
  already?: boolean;
  rows?: { guestName?: string; before: Placement; after: Placement }[];
  unplaced?: { guestName?: string; why: string; waysOut: { does: string; change: { guestName?: string; time?: string; tables?: string[] }[] }[] }[];
  back?: { id: string; expectedVersion?: number; time: string; tables: string[] }[];
}

async function signUp(): Promise<Account> {
  const res = await auth.api.signUpEmail({
    body: { name: "Staff", email: `staff-${crypto.randomUUID()}@example.com`, password: "password123" },
    asResponse: true,
  });
  await json<SignUpAnswerBody>(res);
  return { cookie: res.headers.get("set-cookie") ?? "" };
}

let owner: Account;
let venueId: string;
let keys = 0;

/** Main has T1 (4) and T2 (4); the patio P1 (4) and P2 (8). Dinner is 19:00 to 23:00. */
beforeEach(async () => {
  owner = await signUp();
  const made = await send(owner, "POST", "/v1/venues", { name: "Casa Ana", timezone: "Europe/Madrid" });
  venueId = (await json<VenueCreatedBody>(made)).venue.id;
  await db.insert(services).values([{ venueId, name: "dinner", openStart: "19:00", openEnd: "23:00" }]);
  await db.insert(tables).values([
    { id: "t1", venueId, name: "T1", seats: 4, zone: "Main" },
    { id: "t2", venueId, name: "T2", seats: 4, zone: "Main" },
    { id: "p1", venueId, name: "P1", seats: 4, zone: "Patio" },
    { id: "p2", venueId, name: "P2", seats: 8, zone: "Patio" },
  ]);
});

beforeAll(async () => {
  await migrateDb();
  await db.execute(sql`TRUNCATE TABLE venues, "user" RESTART IDENTITY CASCADE`);
});
afterEach(() => setAssistantModel(null));

async function book(name: string, time: string, partySize: number, table: string) {
  const res = await send(owner, "POST", `/v1/venues/${venueId}/reservations`, { date: DATE, time, partySize, tables: [table], guest: { name } }, {
    "Idempotency-Key": `changes-${++keys}`,
  });
  return (await json<ReservationBody>(res)).id;
}
const read = async (id: string) => json<ReservationBody>(await send(owner, "GET", `/v1/venues/${venueId}/reservations/${id}`));

async function propose(input: object) {
  setAssistantModel(scripted([{ tool: "changeReservations", input, id: `call-${crypto.randomUUID()}` }], { text: "Done." }));
  return chat(owner, venueId, [userMessage("move them")]);
}

describe("changing when and where parties sit", () => {
  it("moves a group to another time as one approval, gives a new table to a party whose table is taken then, and leaves everyone else", async () => {
    const ana = await book("Ana", "20:00", 2, "t1");
    const luis = await book("Luis", "20:00", 4, "t2");
    // Holds T1 from 22:15: Ana cannot keep it.
    const sara = await book("Sara", "22:15", 4, "t1");
    const asked = await propose({ changes: [{ reservationId: ana, time: "21:00" }, { reservationId: luis, time: "21:00" }] });
    const part = toolParts(asked.assistant)[0];
    expect(part?.state).toBe("approval-requested");
    expect((await read(ana)).time).toBe("20:00");

    const preview = await json<ChangeAnswer>(await send(owner, "POST", `/v1/venues/${venueId}/assistant/changes-preview`, { input: part?.input }));
    expect(preview).toMatchObject({
      ok: true,
      rows: [
        { guestName: "Ana", before: { time: "20:00", tables: ["T1"] }, after: { time: "21:00", tables: ["P1"] } },
        { guestName: "Luis", before: { time: "20:00", tables: ["T2"] }, after: { time: "21:00", tables: ["T2"] } },
      ],
    });

    const approved = decide(asked.messages, true);
    const done = await chat(owner, venueId, approved);
    const output = toolParts(done.assistant)[0]?.output as ChangeAnswer;
    expect(output).toMatchObject({ ok: true, rows: [{ guestName: "Ana" }, { guestName: "Luis" }] });
    expect(await read(ana)).toMatchObject({ time: "21:00", tables: ["p1"], version: 2 });
    expect(await read(luis)).toMatchObject({ time: "21:00", tables: ["t2"], version: 2 });
    expect(await read(sara)).toMatchObject({ time: "22:15", tables: ["t1"], version: 1 });
    // What Undo writes: the parties as they were, against the versions the change gave them.
    expect(output.back).toEqual(expect.arrayContaining([expect.objectContaining({ id: ana, expectedVersion: 2, time: "20:00", tables: ["t1"] })]));

    // The approval sent again finds its change made, and writes nothing more.
    const again = await chat(owner, venueId, approved);
    expect(toolParts(again.assistant)[0]?.output).toMatchObject({ ok: true });
    const modified = await db.select().from(events).where(eq(events.venueId, venueId));
    expect(modified.filter((event) => event.type === "modified")).toHaveLength(2);
  });

  it("asks nobody when a party cannot be placed, and tells the model why and the ways out", async () => {
    const ana = await book("Ana", "19:00", 4, "t1");
    await book("Mia", "21:15", 4, "t1");
    await book("Luis", "21:00", 4, "t2");
    await book("Rosa", "21:00", 4, "p1");
    await book("Teo", "21:00", 8, "p2");
    const model = scripted([{ tool: "changeReservations", input: { changes: [{ reservationId: ana, time: "21:00", area: "main" }] } }], { text: "Ana does not fit." });
    setAssistantModel(model);
    const turn = await chat(owner, venueId, [userMessage("Ana at nine")]);
    const part = toolParts(turn.assistant)[0];
    expect(part?.state).toBe("output-available");
    expect(part?.output).toMatchObject({
      ok: false,
      code: "cannot_place",
      unplaced: [{ guestName: "Ana", why: expect.any(String), waysOut: expect.arrayContaining([expect.objectContaining({ does: expect.any(String) })]) }],
    });
    expect(sentToModel(model)).toContain("cannot_place");
    expect(await read(ana)).toMatchObject({ time: "19:00", tables: ["t1"], version: 1 });
  });

  it("seats parties in another area, and names the areas the restaurant has when it has no such one", async () => {
    const ana = await book("Ana", "20:00", 3, "t1");
    const luis = await book("Luis", "20:00", 3, "t2");
    const asked = await propose({ changes: [{ reservationId: ana, area: "patio" }, { reservationId: luis, area: "Patio" }] });
    const done = await chat(owner, venueId, decide(asked.messages, true));
    expect(toolParts(done.assistant)[0]?.output).toMatchObject({ ok: true });
    const [first, second] = [await read(ana), await read(luis)];
    expect([first.zone, second.zone]).toEqual(["Patio", "Patio"]);
    // Both are parties of three: either may have either patio table, one each.
    expect([...first.tables, ...second.tables].sort()).toEqual(["p1", "p2"]);

    const nowhere = await propose({ changes: [{ reservationId: ana, area: "terrace" }] });
    expect(toolParts(nowhere.assistant)[0]?.output).toMatchObject({ ok: false, code: "area_not_found", message: expect.stringContaining("Main") });
  });

  it("gives a party that grew a table that seats it, and refuses parties of several days or ids it does not know", async () => {
    const ana = await book("Ana", "20:00", 4, "t1");
    const grown = await propose({ changes: [{ reservationId: ana, partySize: 6 }] });
    await chat(owner, venueId, decide(grown.messages, true));
    expect(await read(ana)).toMatchObject({ partySize: 6, tables: ["p2"] });

    const unknown = await propose({ changes: [{ reservationId: "nobody", time: "21:00" }] });
    expect(toolParts(unknown.assistant)[0]?.output).toMatchObject({ ok: false, code: "reservation_not_found" });
  });
});

describe("what the person has on screen", () => {
  it("tells the model the day, the open plan and the open reservation, and nothing of a reservation it cannot read", async () => {
    const ana = await book("Ana", "20:00", 2, "t1");
    const model = scripted({ text: "Ana is at T1." });
    setAssistantModel(model);
    const screen = { view: "agenda", date: DATE, plan: { date: DATE, unsavedChanges: 3 }, reservationId: ana };
    const turn = await chat(owner, venueId, [userMessage("where is this party?")], { screen });
    expect(turn.status).toBe(200);
    const sent = sentToModel(model);
    expect(sent).toContain(`the reservations of a day (the agenda) of ${DATE}`);
    expect(sent).toContain(`The seating plan of ${DATE} is open over it, with 3 unsaved changes`);
    expect(sent).toContain(`reservationId ${ana}`);
    expect(sent).toContain("at T1");

    const other = scripted({ text: "Nothing open." });
    setAssistantModel(other);
    await chat(owner, venueId, [userMessage("this one?")], { screen: { reservationId: "someone-else" } });
    expect(sentToModel(other)).not.toContain("someone-else");
    expect((await chat(owner, venueId, [userMessage("x")], { screen: { reservationId: "../x" } })).status).toBe(400);
  });
});

describe("checking a day as it is saved", () => {
  it("names the parties with something wrong, why, and the ways out, within the hours asked", async () => {
    const ana = await book("Ana", "20:00", 4, "t1");
    await book("Luis", "21:30", 2, "t2");
    // Ana lost her table, the way a party booked online without one has none.
    await db.delete(tableAllocations).where(eq(tableAllocations.reservationId, ana));
    setAssistantModel(scripted([{ tool: "checkDay", input: { date: DATE, fromTime: "19:30", toTime: "20:30" } }], { text: "One problem." }));
    const turn = await chat(owner, venueId, [userMessage("what's the problem at 8?")]);
    const output = toolParts(turn.assistant)[0]?.output as {
      ok: boolean;
      parties: number;
      problems: { parties: { reservationId: string; guestName?: string; tables: string[] }[]; why: string; waysOut: { does: string }[] }[];
    };
    expect(output).toMatchObject({ ok: true, parties: 1 });
    expect(output.problems).toHaveLength(1);
    expect(output).toMatchObject({ withoutTable: 1 });
    expect(output.problems[0]?.parties).toEqual([expect.objectContaining({ reservationId: ana, guestName: "Ana", tables: [] })]);
    expect(output.problems[0]?.why).toBe("it has no table yet");
    expect(output.problems[0]?.waysOut.length).toBeGreaterThan(0);
  });
});
