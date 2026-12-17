import { sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { setAssistantModel } from "../src/lib/assistant/model";
import type { ReservationListBody } from "./api-body";
import { chat, decide, scripted, sentToModel, toolParts, userMessage } from "./assistant-helpers";
import { DAY, layoutVenue } from "./layout-helpers";

beforeAll(async () => {
  await migrateDb();
  await db.execute(sql`TRUNCATE TABLE venues, "user" RESTART IDENTITY CASCADE`);
});
afterEach(() => setAssistantModel(null));

describe("createReservation when no single table fits", () => {
  it("reaches the model as a refusal that names the tables that could be joined, and books nothing", async () => {
    const v = await layoutVenue();
    const admin = await v.staff("admin", "Owner");
    const book = { tool: "createReservation", input: { date: DAY, time: "20:00", partySize: 5 }, id: "call-big" };
    const model = scripted([book], { text: "Shall I join them?" });
    setAssistantModel(model);

    const asked = await chat(admin, v.id, [userMessage("book 5 at 8")]);
    const done = await chat(admin, v.id, decide(asked.messages, true));

    expect(toolParts(done.assistant)[0]?.output).toEqual({ ok: false, code: "no_suitable_table", joinable: ["P1", "P2"], zone: "Terrace" });
    expect(sentToModel(model)).toContain('"joinable":["P1","P2"]');
    const day = await v.send<ReservationListBody>("GET", `/reservations?date=${DAY}`);
    expect(day.body.reservations).toHaveLength(0);
  });

  it("books exactly the tables the person then chose, by name", async () => {
    const v = await layoutVenue();
    const admin = await v.staff("admin", "Owner");
    const book = { tool: "createReservation", input: { date: DAY, time: "20:00", partySize: 5, tables: ["P1", "P2"] }, id: "call-join" };
    setAssistantModel(scripted([book], { text: "Booked." }));

    const asked = await chat(admin, v.id, [userMessage("join P1 and P2 for 5")]);
    const done = await chat(admin, v.id, decide(asked.messages, true));

    expect(toolParts(done.assistant)[0]?.output).toMatchObject({ ok: true, reservation: { tables: [{ name: "P1" }, { name: "P2" }] } });
  });
});
