import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { reservations, services } from "../src/db/schema";
import { getAvailability } from "../src/lib/reservations";
import { saturdayAhead } from "./dates";
import { seatingVenue } from "./seating-helpers";

const DATE = saturdayAhead();

beforeAll(async () => {
  await migrateDb();
});

describe("the free times of a day", () => {
  it("cost the same few queries however long the day is, and see every table and allowance", async () => {
    const v = await seatingVenue("grid", [{ id: "t1", seats: 4 }], { overbookingCeiling: 2 });
    await db.insert(services).values([{ venueId: v.id, name: "all day", openStart: "00:00", openEnd: "24:00" }]);
    await v.book({ date: DATE, time: "20:00", partySize: 4 });
    const select = vi.spyOn(db, "select");
    const times = async (partySize: number) => {
      const day = await getAvailability(db, v.id, DATE, partySize);
      // The helper's Dinner owns its own hours inside the day, so the day's times are both lists together.
      return new Map(Object.values(day).flat().map((slot) => [slot.time, slot.available]));
    };
    const three = await times(3);
    const queries = select.mock.calls.length;
    select.mockRestore();
    expect(three.size).toBe(96);
    // The venue, its hours, its floor layouts, and what the room holds. One query more per start is what made the screen slow.
    expect(queries).toBeLessThanOrEqual(7);
    expect([three.get("18:00"), three.get("18:15"), three.get("21:45"), three.get("22:00")]).toEqual([true, false, false, true]);
    expect((await times(2)).get("20:00")).toBe(true);
    await v.book({ date: DATE, time: "20:00", partySize: 2 });
    expect((await times(2)).get("20:00")).toBe(false);
  });
});

describe("hours that overlap", () => {
  it("list each time once, under the hours a booking at that time is filed under", async () => {
    const v = await seatingVenue("overlap", [{ id: "t1", seats: 4 }]);
    // The helper's Dinner runs 19:00 to 23:00; an event runs across its start.
    await db.insert(services).values([{ venueId: v.id, name: "event", openStart: "17:00", openEnd: "20:00" }]);
    const day = await getAvailability(db, v.id, DATE, 2);
    const event = (day.event ?? []).map((slot) => slot.time);
    const dinner = (day.dinner ?? []).map((slot) => slot.time);
    expect(event[0]).toBe("17:00");
    expect(event.at(-1)).toBe("19:45");
    expect(dinner[0]).toBe("20:00");
    const all = [...event, ...dinner];
    expect(new Set(all).size).toBe(all.length);
    await v.book({ date: DATE, time: "19:30", partySize: 2 });
    const [row] = await db.select({ service: reservations.service }).from(reservations).where(eq(reservations.venueId, v.id));
    expect(row?.service).toBe("event");
  });
});
