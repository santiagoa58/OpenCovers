import { beforeAll, describe, expect, it } from "vitest";
import { migrateDb } from "../src/db/migrate";
import type { TableAvailabilityBody } from "./api-body";
import { saturdayAhead } from "./dates";
import { seatingVenue } from "./seating-helpers";

const DATE = saturdayAhead();

beforeAll(async () => {
  await migrateDb();
});

describe("the tables free for a party being moved", () => {
  it("leave the party's own tables out of what is held, and still show everybody else's", async () => {
    const v = await seatingVenue("except", [{ id: "t1", seats: 2 }, { id: "t2", seats: 2 }]);
    const moving = await v.book({ date: DATE, time: "20:00", partySize: 2, tables: ["t1"] });
    await v.book({ date: DATE, time: "20:00", partySize: 2, tables: ["t2"] });
    const ask = async (query: string) =>
      (await v.send<TableAvailabilityBody>(`/tables/availability?date=${DATE}&time=20:30&partySize=2${query}`)).body.tables;
    const plain = await ask("");
    expect(plain.map((t) => [t.id, t.available])).toEqual([["t1", false], ["t2", false]]);
    const moved = await ask(`&except=${moving.id}`);
    expect(moved.map((t) => [t.id, t.available])).toEqual([["t1", true], ["t2", false]]);
  });
});
