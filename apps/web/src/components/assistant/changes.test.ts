import { describe, expect, it } from "vitest";
import { t } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { todayIso } from "@/lib/date";
import { useUiStore } from "@/stores/ui-store";
import { addedTables, canUndo, changeKind, changeTitle, isRemoval, modifyRows, shortDate, type ToolCall } from "./changes";
import { setupChange } from "./setup-changes";

const call = (name: string, input: object): ToolCall => ({
  id: "c1",
  name,
  state: "approval-requested",
  input: input as ToolCall["input"],
  output: null,
});
const YEAR = Number(todayIso().slice(0, 4));

describe("what a change would do", () => {
  it("names the year of a day in another year, and only then", () => {
    expect(shortDate(`${YEAR + 1}-03-04`)).toContain(String(YEAR + 1));
    expect(shortDate(`${YEAR}-03-04`)).not.toContain(String(YEAR));
  });

  it("counts a note that is cleared as a change", () => {
    const reservation = { id: "r1", commentary: "Window", guest: {} } as Reservation;
    expect(modifyRows(call("modifyReservation", { note: "" }), reservation, [])).toEqual([{ field: "note", before: "Window", after: "" }]);
    expect(modifyRows(call("modifyReservation", { note: "Window" }), reservation, [])).toEqual([]);
  });

  it("says which days close and which open again, however the ranges are cut", () => {
    const rows = (from: object[], to: object[]) =>
      setupChange(call("updateBookingRules", { blockedDates: to }), { settings: { blockedDates: from } }, { t, time: (value) => value }).rows;
    const day = (date: number) => `${YEAR}-12-${date}`;
    const range = (from: number, to = from) => ({ from: day(from), to: day(to) });
    expect(rows([range(24, 26)], [range(24), range(25), range(26)])).toEqual([]);
    expect(rows([range(24)], [range(24, 25)])).toEqual([{ label: "Closes on", after: shortDate(day(25)) }]);
    expect(rows([range(20, 26)], [range(20, 21), range(24, 26)])).toEqual([
      { label: "Opens again on", after: t("setup.policy.blockedRange", { from: shortDate(day(22)), to: shortDate(day(23)) }) },
    ]);
  });

  it("stops a table whose name is taken, and opening hours or a table that are gone", () => {
    const now = { services: [], tables: [{ id: "t1", name: "T1", seats: 4 }] as never, members: [] };
    const blocked = (name: string, input: object) => setupChange(call(name, input), now, { t, time: (value) => value }).blocked;
    expect(blocked("saveTable", { name: "t1", seats: 4 })).toBe("assistant.refused.tableNameTaken");
    expect(blocked("saveTable", { name: "T2", seats: 4 })).toBeUndefined();
    expect(blocked("removeTable", { table: "T9" })).toBe("assistant.refused.tableNotFound");
    expect(blocked("removeOpeningHours", { name: "tea" })).toBe("assistant.refused.hoursNotFound");
    expect(blocked("saveOpeningHours", { name: "tea", openStart: "16:00" })).toBe("assistant.refused.bothTimes");
    expect(blocked("removeMember", { userId: "u9" })).toBe("errors.api.member_not_found");
  });

  it("says that opening hours repeat every week, in both languages", () => {
    const words = { t, time: (value: string) => value };
    const when = (input: object, services: object[] = []) => setupChange(call("saveOpeningHours", input), { services: services as never }, words).when;
    expect(when({ name: "Tea", openStart: "16:00", openEnd: "19:00", days: [4] })).toBe("Every Thursday, 16:00–19:00");
    expect(when({ name: "Tea", openStart: "16:00", openEnd: "19:00", days: [6, 7] })).toBe("Every Saturday and Sunday, 16:00–19:00");
    expect(when({ name: "Tea", openStart: "16:00", openEnd: "19:00" })).toBe("Every day, 16:00–19:00");
    // What is not sent stays as it is: only the closing time moves.
    expect(when({ name: "Tea", openEnd: "20:00" }, [{ name: "Tea", openStart: "16:00", openEnd: "19:00", days: [4] }])).toBe("Every Thursday, 16:00–20:00");
    expect(setupChange(call("removeOpeningHours", { name: "Tea" }), { services: [] }, words).when).toBeUndefined();
    useUiStore.setState({ locale: "es" });
    try {
      expect(when({ name: "Té", openStart: "16:00", openEnd: "19:00", days: [4] })).toBe("Cada jueves, de 16:00 a 19:00");
    } finally {
      useUiStore.setState({ locale: "en" });
    }
  });
});

describe("adding several tables at once", () => {
  const words = { t, time: (value: string) => value };
  const names = (prefix: string, count: number, seats: number, zone: string) =>
    Array.from({ length: count }, (_, index) => ({ name: `${prefix}${index + 1}`, seats, zone }));
  const tables = [...names("A", 15, 4, "Main"), ...names("P", 12, 2, "Patio")];

  it("is one change that lists each area on a line, and is titled with how many", () => {
    const add = call("addTables", { tables });
    expect(changeTitle(add)).toBe("Add 27 tables");
    expect(setupChange(add, { tables: [] }, words)).toEqual({
      subject: "27 tables",
      rows: [
        { label: "Main", after: "A1–A15, 4 seats each" },
        { label: "Patio", after: "P1–P12, 2 seats each" },
      ],
    });
  });

  it("leaves out a table that is there as asked, and refuses the whole change when a name is used by another", () => {
    const asked = call("addTables", { tables: [{ name: "T1", seats: 4 }, { name: "T2", seats: 2, zone: "Bar", shape: "square" }] });
    const there = (seats: number) => ({ tables: [{ id: "t1", name: "T1", seats }] as never });
    expect(setupChange(asked, there(4), words).rows).toEqual([{ label: "Bar", after: "T2, 2 seats, square" }]);
    expect(setupChange(asked, there(6), words).blocked).toBe("assistant.refused.tableNameTaken");
  });

  it("can be undone only for the tables it made", () => {
    const done = { ...call("addTables", { tables }), state: "output-available", output: { ok: true, added: [{ id: "a1" }, { id: "a2" }], alreadyThere: [{ id: "t1" }] } };
    expect(addedTables(done).map((row) => row.id)).toEqual(["a1", "a2"]);
    expect(canUndo(done, undefined)).toBe(true);
    expect(canUndo({ ...done, output: { ok: true, added: [], alreadyThere: [{ id: "t1" }] } }, undefined)).toBe(false);
  });
});

describe("a change made through the app's general tool", () => {
  it("is a change, or a removal for DELETE, and never has an Undo", () => {
    const change = call("changeApp", { method: "PATCH", path: "/tables/t1", body: { seats: 6 }, summary: "Seat six at T1." });
    const removal = call("changeApp", { method: "DELETE", path: "/blocklist/b1", summary: "Unblock." });
    expect(changeKind(change)).toBe("appChange");
    expect(changeKind(removal)).toBe("appRemove");
    expect(isRemoval(changeKind(removal))).toBe(true);
    expect(changeTitle(change)).toBe(t("assistant.change.appChange"));
    expect(canUndo({ ...change, state: "output-available", output: { ok: true, before: {} } }, undefined)).toBe(false);
  });
});
