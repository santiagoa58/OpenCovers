import { describe, expect, it } from "vitest";
import { type GuestList, listParties, listRows } from "./guest-list";

const row = (name: string, guests: number | null, time: string, note?: string): GuestList["rows"][number] => ({
  asWritten: `${note ?? ""} ${name} ${guests ?? ""}`.trim(),
  name,
  guests,
  time,
  ...(note ? { note } : {}),
});

describe("reading a list into rows to check", () => {
  it("keeps everything else on a line as the party's note, both rooms included", () => {
    const list: GuestList = { rows: [row("Ana Ruiz & Leo Park", 9, "17:30", "310 & 623")] };
    const [party] = listParties(listRows(list, [], []));
    expect(party).toMatchObject({ name: "Ana Ruiz & Leo Park", note: "310 & 623", partySize: 9, time: "17:30" });
  });

  it("gives every party the visit the list states for all of them, unless its own line says another", () => {
    const list: GuestList = { stayMinutes: 60, rows: [row("Ana", 2, "16:00"), { ...row("Leo", 4, "16:15"), stayMinutes: 90 }, row("Mia", 3, "16:30")] };
    expect(listRows(list, [], []).map((one) => one.stay)).toEqual([60, 90, 60]);
    expect(listRows({ rows: [row("Ana", 2, "16:00")] }, [], [])[0]?.stay).toBeNull();
  });

  it("points out a party that may be on the list twice, once, at its second line", () => {
    const list: GuestList = {
      rows: [row("Ana Ruiz", 4, "17:15", "627"), row("Leo Park", 2, "17:15"), row("Ana Ruis", 4, "18:30", "627"), row("Leo Park", 2, "19:00"), row("Mia", 3, "19:00", "627")],
    };
    expect(listRows(list, [], []).map((one) => one.twiceAt)).toEqual([null, null, "17:15", "17:15", null]);
  });
});
