import { sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { services, tables } from "../src/db/schema";
import { setAssistantModel } from "../src/lib/assistant/model";
import { auth } from "../src/lib/auth";
import { toTimestamp } from "../src/lib/time";
import type { ReservationBody, SignUpAnswerBody, VenueCreatedBody } from "./api-body";
import { chat, decide, scripted, send, toolParts, userMessage } from "./assistant-helpers";
import { saturdayAhead } from "./dates";
import { json } from "./json";

/**
 * The assistant's own way of moving parties (`changeReservations`, C79 and C84) during service: the parties that sit,
 * have left, cancelled or did not come stay exactly as they are, whatever it is asked to move around them.
 */

const DATE = saturdayAhead();
const clock = (time: string) => vi.setSystemTime(toTimestamp(DATE, time, "Europe/Madrid"));

beforeAll(async () => {
  await migrateDb();
  await db.execute(sql`TRUNCATE TABLE venues, "user" RESTART IDENTITY CASCADE`);
});
afterEach(() => {
  setAssistantModel(null);
  vi.useRealTimers();
});

let keys = 0;

/** Dinner at 20:30, as in `seating-plan-mid-service.test.ts`, run by a signed-in owner. */
async function midService() {
  vi.useFakeTimers({ toFake: ["Date"] });
  clock("12:00");
  const res = await auth.api.signUpEmail({
    body: { name: "Staff", email: `staff-${crypto.randomUUID()}@example.com`, password: "password123" },
    asResponse: true,
  });
  await json<SignUpAnswerBody>(res);
  const owner = { cookie: res.headers.get("set-cookie") ?? "" };
  const made = await send(owner, "POST", "/v1/venues", { name: "Mid service", timezone: "Europe/Madrid" });
  const venueId = (await json<VenueCreatedBody>(made)).venue.id;
  await db.insert(services).values([{ venueId, name: "dinner", openStart: "19:00", openEnd: "23:00" }]);
  await db.insert(tables).values(["t1", "t2", "t3", "t4", "t5"].map((id) => ({ id, venueId, name: id.toUpperCase(), seats: 4, zone: "" })));
  const post = (path: string, body: unknown) => send(owner, "POST", `/v1/venues/${venueId}${path}`, body, { "Idempotency-Key": `mid-${++keys}` });
  const book = async (time: string, table: string) => (await json<ReservationBody>(await post("/reservations", { date: DATE, time, partySize: 4, tables: [table] }))).id;
  const seated = await book("19:00", "t1");
  const ended = await book("19:00", "t2");
  const noShow = await book("19:00", "t3");
  const cancelled = await book("19:30", "t4");
  const late = await book("20:00", "t5");
  const future = await book("21:00", "t2");
  clock("20:30");
  for (const [id, status] of [[seated, "seated"], [ended, "seated"], [ended, "attended"], [noShow, "no_show"]]) {
    expect((await post(`/reservations/${id}/status`, { status })).status).toBe(200);
  }
  expect((await post(`/reservations/${cancelled}/cancel`, {})).status).toBe(200);
  const read = async (id: string) => json<ReservationBody>(await send(owner, "GET", `/v1/venues/${venueId}/reservations/${id}`));
  const fixed = [seated, ended, noShow, cancelled];
  const before = await Promise.all(fixed.map(read));
  return { owner, venueId, read, fixed, before, late, future, ended, noShow, cancelled };
}

describe("the assistant moving parties during service", () => {
  it("moves the parties still to come and leaves every party that sits, left, cancelled or did not come as it was", async () => {
    const { owner, venueId, read, fixed, before, late, future } = await midService();
    // Both at 21:30: the late party keeps T5; the 21:00 party keeps T2, which nobody holds then.
    setAssistantModel(scripted([{ tool: "changeReservations", input: { changes: [{ reservationId: late, time: "21:30" }, { reservationId: future, time: "21:30" }] } }], { text: "Done." }));
    const asked = await chat(owner, venueId, [userMessage("move the 8 and the 9 o'clock to half past nine")]);
    expect(toolParts(asked.assistant)[0]?.state).toBe("approval-requested");
    const done = await chat(owner, venueId, decide(asked.messages, true));
    expect(toolParts(done.assistant)[0]?.output).toMatchObject({ ok: true });
    expect(await read(late)).toMatchObject({ time: "21:30", status: "booked" });
    expect(await read(future)).toMatchObject({ time: "21:30", status: "booked" });
    expect(await Promise.all(fixed.map(read))).toEqual(before);
  });

  it("refuses at once to change a party that left, cancelled or did not come", async () => {
    const { owner, venueId, read, fixed, before, ended, noShow, cancelled } = await midService();
    for (const id of [ended, noShow, cancelled]) {
      setAssistantModel(scripted([{ tool: "changeReservations", input: { changes: [{ reservationId: id, tables: ["T4"] }] } }], { text: "No." }));
      const turn = await chat(owner, venueId, [userMessage("move them")]);
      const part = toolParts(turn.assistant)[0];
      expect(part?.state).toBe("output-available");
      expect(part?.output).toMatchObject({ ok: false, code: "invalid_transition" });
    }
    expect(await Promise.all(fixed.map(read))).toEqual(before);
  });
});
