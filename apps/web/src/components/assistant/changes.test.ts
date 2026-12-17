import { describe, expect, it } from "vitest";
import { t } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { todayIso } from "@/lib/date";
import { modifyRows, shortDate, type ToolCall } from "./changes";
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
});
