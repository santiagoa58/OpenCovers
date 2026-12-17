import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { services } from "../src/db/schema";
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
      return new Map(day["all day"]?.map((slot) => [slot.time, slot.available]));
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
