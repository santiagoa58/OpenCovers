import { eq, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import { tables } from "../src/db/schema";
import { migrateDb } from "../src/db/migrate";
import { setAssistantModel } from "../src/lib/assistant/model";
import { layoutProposals } from "../src/lib/assistant/layout-proposals";
import { layoutTools } from "../src/lib/assistant/layout-tools";
import { assistantInstructions } from "../src/lib/assistant/prompt";
import type { VenueApi } from "../src/lib/assistant/venue-api";
import type { LayoutsView } from "../src/lib/layouts";
import { addDays } from "../src/lib/time";
import { chat, decide, scripted, sentToModel, toolParts, userMessage } from "./assistant-helpers";
import { changes, DAY, GROUPS, layoutVenue, RAIN } from "./layout-helpers";

const unused = async (): Promise<never> => {
  throw new Error("not called");
};

type Venue = Awaited<ReturnType<typeof layoutVenue>>;

/** What a layout tool answers once it ran: the layouts as the app draws them, what they were, and what the change was. */
interface LayoutAnswer {
  ok: boolean;
  code?: string;
  message?: string;
  subject: { kind: string; choiceId: string };
  was: Pick<LayoutsView, "version" | "on">;
  view: LayoutsView;
}

/** A table in a list the model reads, with what the layout on makes of it. */
interface TableLine {
  name: string;
  closed?: boolean;
  extra?: boolean;
  joinedWith?: string[];
  seatsTogether?: number;
}

beforeAll(async () => {
  await migrateDb();
  await db.execute(sql`TRUNCATE TABLE venues, "user" RESTART IDENTITY CASCADE`);
});
afterEach(() => setAssistantModel(null));

const preview = async (v: Venue, tool: string, input: Record<string, unknown>): Promise<LayoutAnswer> => {
  const { version } = await v.layouts();
  const res = await v.send("POST", "/assistant/layout-preview", { tool, input: { version, ...input } });
  expect(res.status).toBe(200);
  return res.body as LayoutAnswer;
};
/** Asks, and answers the card: what the person sees in the app, then Apply. */
async function applied(v: Venue, tool: string, input: Record<string, unknown>) {
  const who = await v.staff("write", "Bea");
  const model = scripted([{ tool, input, id: crypto.randomUUID() }], { text: "Done." });
  setAssistantModel(model);
  const asked = await chat(who, v.id, [userMessage("please")]);
  const done = await chat(who, v.id, decide(asked.messages, true));
  return { who, model, asked, done, output: toolParts(done.assistant)[0].output as LayoutAnswer };
}

describe("reading the layouts", () => {
  it("tells the model in names what each one does, when it is on, what is planned and who needs a table", async () => {
    const v = await layoutVenue();
    await v.book({ tables: ["p1"], guest: { name: "Sam", contact: "+34600111222" } });
    await v.save({ layouts: [RAIN, GROUPS], schedules: [{ id: "s1", layoutId: "groups", from: null, until: "2020-01-01", days: [6, 7], start: "18:00", end: "23:00" }] });
    await v.choose({ layoutId: "rain", when: { date: DAY, start: "18:00", end: "23:00" } });
    const model = scripted([{ tool: "getLayouts", input: {} }], [{ tool: "getLayouts", input: { date: DAY, time: "20:00" } }], { text: "Here." });
    setAssistantModel(model);
    const turn = await chat(await v.staff("write", "Bea"), v.id, [userMessage("which layouts?")]);
    const [now, then] = toolParts(turn.assistant).map((part) => part.output as Record<string, unknown>);
    expect(now).toMatchObject({
      ok: true,
      version: 2,
      on: { layout: "normal", why: "nothing else is on" },
      layouts: [
        { id: "rain", name: "Rain", closes: ["P1", "P2"] },
        { id: "groups", name: "Big groups", joins: [{ tables: ["T1", "T2"], seats: 5 }] },
      ],
      schedules: [{ id: "s1", layout: "Big groups", until: "2020-01-01", weekdays: [6, 7], start: "18:00", end: "23:00" }],
      planned: [{ layout: "Rain", from: `${DAY} 18:00`, until: `${DAY} 23:00`, by: "Ana" }],
      needTable: [{ date: DAY, parties: [{ time: "20:00", guestName: "Sam", partySize: 2, tables: ["P1"] }] }],
      canUndoChangeBy: "Ana",
    });
    expect(then.on).toMatchObject({ layout: "Rain", why: "chosen by Ana", until: `${DAY} 23:00`, closes: ["P1", "P2"] });
    expect(sentToModel(model)).not.toContain("600111222");
  });

  it("marks what is closed, joined or extra wherever tables are listed, and never as free", async () => {
    const v = await layoutVenue();
    const extraTables = [{ id: "x1", name: "Extra 1", seats: 6 }];
    await v.choose({ layoutId: null, changes: changes({ closed: ["p1"], extra: ["x1"], joins: [{ tables: ["t1", "t2"], seats: 5 }] }), extraTables, when: { date: DAY } });
    setAssistantModel(
      scripted(
        [
          { tool: "getFloorStatus", input: { date: DAY, time: "20:00" } },
          { tool: "findFreeTables", input: { date: DAY, time: "20:00", partySize: 4 } },
          { tool: "listTables", input: {} },
        ],
        { text: "Here." },
      ),
    );
    const turn = await chat(await v.staff("write", "Bea"), v.id, [userMessage("what is free?")]);
    const [floor, free, all] = toolParts(turn.assistant).map((part) => part.output) as [
      { tables: TableLine[] },
      { free: TableLine[]; notOffered: TableLine[] },
      { tables: TableLine[] },
    ];
    const row = (rows: TableLine[], name: string) => rows.find((each) => each.name === name);
    expect(row(floor.tables, "P1")).toMatchObject({ closed: true });
    expect(row(floor.tables, "T1")).toMatchObject({ joinedWith: ["T2"], seatsTogether: 5 });
    expect(row(floor.tables, "Extra 1")).toMatchObject({ extra: true });
    expect(free.free.map((each) => each.name).sort()).toEqual(["Extra 1", "P2", "T1", "T2"]);
    expect(row(free.free, "T2")).toMatchObject({ joinedWith: ["T1"], seatsTogether: 5 });
    expect(free.notOffered).toEqual([expect.objectContaining({ name: "P1", closed: true })]);
    expect(row(all.tables, "Extra 1")).toMatchObject({ extra: true });
    expect(row(all.tables, "T1")).not.toHaveProperty("extra");
  });
});

describe("proposing a change of the layouts", () => {
  it("waits for the person, writes once they apply, and tells the model what is true then", async () => {
    const v = await layoutVenue();
    const party = await v.book({ tables: ["p1"], guest: { name: "Sam", contact: "+34600111222" } });
    const who = await v.staff("write", "Bea");
    const model = scripted([{ tool: "switchLayout", input: { version: 0, close: ["P1", "p2"], date: DAY }, id: "close-1" }], { text: "Closed." });
    setAssistantModel(model);
    const asked = await chat(who, v.id, [userMessage("no terrace that day")]);
    expect(toolParts(asked.assistant)[0]).toMatchObject({ state: "approval-requested" });
    expect(await v.layouts()).toMatchObject({ version: 0, choices: [] });

    const done = await chat(who, v.id, decide(asked.messages, true));
    const output = toolParts(done.assistant)[0].output as LayoutAnswer;
    expect(output).toMatchObject({ ok: true, subject: { kind: "planned" }, was: { version: 0 }, view: { version: 1, undo: { by: "Bea" } } });
    expect(output.view.choices[0]).toMatchObject({ id: output.subject.choiceId, changes: { closed: ["p1", "p2"] }, by: "Bea" });
    const told = sentToModel(model);
    expect(told).toContain(`"needTable":[{"date":"${DAY}","parties":[{"reservationId":"${party.id}","time":"20:00","guestName":"Sam","partySize":2,"tables":["P1"]}]}]`);
    expect(told).not.toContain("600111222");
    expect((await v.send("POST", "/reservations", { date: DAY, time: "20:00", partySize: 2, tables: ["p2"] })).body.code).toBe("table_unavailable");

    // Undo in the app marks the call: the model then hears that it was taken back, not what it had left.
    const marked = done.messages.map((message) => ({
      ...message,
      parts: message.parts.map((part) => ("toolCallId" in part && part.state === "output-available" ? { ...part, output: { ...(part.output as object), undone: true } } : part)),
    })) as typeof done.messages;
    const later = scripted({ text: "Understood." });
    setAssistantModel(later);
    await chat(who, v.id, [...marked, userMessage("so?")]);
    expect(sentToModel(later)).toContain('"undone":true');
    expect(sentToModel(later)).not.toContain('"needTable"');

    // The answer may be lost on its way. Sent again, it finds its own change there and says so.
    const again = await chat(who, v.id, decide(asked.messages, true));
    expect(toolParts(again.assistant)[0].output).toMatchObject({ ok: true, already: true });
    expect((await v.layouts()).version).toBe(1);
  });

  it("is not applied when someone changed the layouts meanwhile, and says who", async () => {
    const v = await layoutVenue();
    const who = await v.staff("write", "Bea");
    const model = scripted([{ tool: "switchLayout", input: { version: 0, close: ["T1"] }, id: "late" }], { text: "Ana changed them." });
    setAssistantModel(model);
    const asked = await chat(who, v.id, [userMessage("close T1")]);
    await v.save({ layouts: [RAIN] });
    const card = await v.send("POST", "/assistant/layout-preview", { tool: "switchLayout", input: { version: 0, close: ["T1"] } });
    expect(card.body).toMatchObject({ ok: false, code: "layouts_changed", details: { by: "Ana" } });

    const done = await chat(who, v.id, decide(asked.messages, true));
    expect(toolParts(done.assistant)[0].output).toMatchObject({ ok: false, code: "layouts_changed", message: expect.stringContaining('by "Ana"') });
    expect(await v.layouts()).toMatchObject({ version: 1, choices: [] });
  });

  it("goes back to the model as a reason when it cannot be done, without a card and without a write", async () => {
    const v = await layoutVenue();
    const model = scripted([{ tool: "switchLayout", input: { version: 0, close: ["T9", "T1"] } }], [{ tool: "switchLayout", input: { version: 0, close: ["T1"] }, id: "right" }]);
    setAssistantModel(model);
    const turn = await chat(await v.staff("write", "Bea"), v.id, [userMessage("close T9")]);
    const [wrong, right] = toolParts(turn.assistant);
    expect(wrong).toMatchObject({ state: "output-available", output: { ok: false, code: "table_not_found", message: expect.stringContaining('"T9"') } });
    expect(right).toMatchObject({ state: "approval-requested" });
    expect((await v.layouts()).version).toBe(0);
  });

  it("shows one at a time, because the second would be made against layouts that the first changes", async () => {
    const v = await layoutVenue();
    setAssistantModel(
      scripted([
        { tool: "switchLayout", input: { version: 0, close: ["T1"] }, id: "one" },
        { tool: "saveLayout", input: { version: 0, name: "Rain", close: ["P1"] }, id: "two" },
      ], { text: "never asked" }),
    );
    const turn = await chat(await v.staff("write", "Bea"), v.id, [userMessage("both")]);
    const states = toolParts(turn.assistant).map((part) => part.state);
    expect(states.sort()).toEqual(["approval-requested", "output-available"]);
    expect((await v.layouts()).version).toBe(0);
  });

  it("is offered to Admin and Can edit, and a person who only views gets no preview", async () => {
    const v = await layoutVenue();
    for (const role of ["write", "admin"] as const) {
      const model = scripted({ text: "Hi." });
      setAssistantModel(model);
      await chat(await v.staff(role, role), v.id, [userMessage("hi")]);
      const offered = model.doStreamCalls[0].tools?.map((each) => each.name);
      expect(offered).toEqual(expect.arrayContaining(["getLayouts", "switchLayout", "saveLayout", "removeLayout", "takeBackLayout"]));
      expect(offered?.includes("saveTable")).toBe(role === "admin");
    }
    const reader = await v.staff("read", "Rui");
    const body = { tool: "switchLayout", input: { version: 0, close: ["T1"] } };
    expect((await v.send("POST", "/assistant/layout-preview", body, reader)).body.code).toBe("forbidden");
    expect((await v.send("POST", "/assistant/layout-preview", { tool: "saveTable", input: {} })).body.code).toBe("invalid_request");
  });
});

describe("what a proposal would do", () => {
  it("starts from what is on then, and from a named layout when one is named", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN, GROUPS] });
    await v.choose({ layoutId: "rain", when: { now: true, until: "today" } });
    const closing = await preview(v, "switchLayout", { close: ["T1"] });
    expect(closing.subject.kind).toBe("now");
    expect(closing.view.on).toMatchObject({ layoutId: "rain", changed: true, changes: { closed: ["p1", "p2", "t1"] } });
    expect(closing.view.on.until).toBe(closing.was.on.until);
    const named = await preview(v, "switchLayout", { layout: "big groups", until: "changed" });
    expect(named.view.on).toMatchObject({ layoutId: "groups", changed: false, until: null });
    const normal = await preview(v, "switchLayout", { layout: "normal" });
    expect(normal.view.on).toMatchObject({ layoutId: null, changed: false, reason: "choice" });
    expect((await v.layouts()).version).toBe(2);
  });

  it("asks which layout to start from when another takes over in between", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN], schedules: [{ id: "s", layoutId: "rain", from: null, until: null, days: [1, 2, 3, 4, 5, 6, 7], start: "21:00", end: "23:00" }] });
    const open = { close: ["T1"], date: DAY };
    expect(await preview(v, "switchLayout", open)).toMatchObject({ ok: false, code: "layout_changes_meanwhile", message: expect.stringContaining(`Rain from ${DAY} 21:00`) });
    expect(await preview(v, "switchLayout", { ...open, from: "18:00", to: "20:00" })).toMatchObject({ ok: true });
    expect((await preview(v, "switchLayout", { ...open, layout: "Rain" })).view.choices[0]).toMatchObject({ layoutId: "rain", changes: { closed: ["p1", "p2", "t1"] } });
  });

  it("joins, adds, opens, separates and moves tables", async () => {
    const v = await layoutVenue();
    const made = await preview(v, "switchLayout", {
      add: [{ name: "Banquet", seats: 8, zone: "Terrace" }],
      join: [{ tables: ["T1", "T2"] }, { tables: ["P1", "Banquet"], seats: 11 }],
      move: [{ table: "P2", x: 300, y: 40 }],
    });
    const [extra] = made.view.extraTables;
    expect(extra).toMatchObject({ name: "Banquet", seats: 8, zone: "Terrace" });
    expect(made.view.on.changes).toEqual({
      closed: [],
      extra: [extra.id],
      joins: [{ tables: [extra.id, "p1"], seats: 11 }, { tables: ["t1", "t2"], seats: 4 }],
      moved: [{ id: "p2", x: 300, y: 40, rotation: 0 }],
    });
    await v.save({ layouts: [RAIN, GROUPS] });
    const opened = await preview(v, "saveLayout", { layout: "Rain", open: ["P1"], join: [{ tables: ["P1", "T1"] }] });
    expect(opened.view.layouts[0].changes).toMatchObject({ closed: ["p2"], joins: [{ tables: ["p1", "t1"], seats: 6 }] });
    expect((await preview(v, "saveLayout", { layout: "groups", separate: ["T1"] })).view.layouts[1].changes.joins).toEqual([]);
  });

  it("puts added tables where they are asked to stand, side by side, and never on another table", async () => {
    const v = await layoutVenue();
    const at = (id: string, posX: number, posY: number) => db.update(tables).set({ posX, posY }).where(eq(tables.id, id));
    await Promise.all([at("t1", 60, 60), at("t2", 180, 60), at("p1", 300, 60), at("p2", 420, 60)]);
    const split = await preview(v, "switchLayout", {
      close: ["P1"],
      add: [
        { name: "P1.1", seats: 2, at: "P1" },
        { name: "P1.2", seats: 2, at: "P1" },
        { name: "P1.3", seats: 2, at: "P1" },
      ],
    });
    // The closed table's own place first, then to the right, past the table that stands there.
    expect(split.view.extraTables.map(({ name, posX, posY }) => [name, posX, posY])).toEqual([
      ["P1.1", 300, 60],
      ["P1.2", 540, 60],
      ["P1.3", 660, 60],
    ]);
    // Given no place, a table goes to a free one, not on a closed table either.
    const free = await preview(v, "switchLayout", { close: ["P1"], add: [{ name: "Bar", seats: 2 }] });
    expect(free.view.extraTables).toMatchObject([{ name: "Bar", posX: 540, posY: 60 }]);
    expect((await preview(v, "switchLayout", { add: [{ name: "Bar", seats: 2, at: "Nowhere" }] })).code).toBe("table_not_found");
  });

  it("moves an extra table itself, not as a move of the layout", async () => {
    const v = await layoutVenue();
    const made = await preview(v, "switchLayout", { add: [{ name: "Banquet", seats: 8, x: 60, y: 60 }] });
    const [extra] = made.view.extraTables;
    await v.save({ layouts: [{ id: "rain", name: "Rain", changes: changes({ extra: [extra.id] }) }], extraTables: [extra] });
    const moved = await preview(v, "saveLayout", { layout: "Rain", move: [{ table: "Banquet", x: 300, y: 200 }] });
    expect(moved.view.layouts[0].changes.moved).toEqual([]);
    expect(moved.view.extraTables).toMatchObject([{ id: extra.id, posX: 300, posY: 200 }]);
  });

  it("says what is wrong with a reference or a combination", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN, GROUPS] });
    const cases: [string, Record<string, unknown>, string, string][] = [
      ["switchLayout", { layout: "Snow" }, "layout_not_found", '"Rain", "Big groups"'],
      ["switchLayout", { layout: "Rain", join: [{ tables: ["P1", "T1"] }] }, "invalid_request", 'Closed, so not to be joined: "P1"'],
      ["switchLayout", { close: ["T1"], open: ["T1"] }, "invalid_request", 'Both closed and in use: "T1"'],
      ["switchLayout", { layout: "Rain", date: addDays(DAY, -30) }, "invalid_request", "still to come"],
      ["switchLayout", { add: [{ name: "T1", seats: 2 }] }, "table_name_taken", '"T1"'],
      ["saveLayout", { name: "rain", close: ["T1"] }, "layout_name_taken", '"Rain"'],
      ["saveLayout", { layout: "Rain", schedules: [{ id: "nope" }] }, "schedule_not_found", '"nope"'],
      ["saveLayout", { layout: "Rain", close: ["P1"] }, "nothing_changes", "already like this"],
      ["takeBackLayout", { what: "end_current" }, "nothing_changes", "already on"],
      ["takeBackLayout", { what: "drop_planned" }, "nothing_changes", "Nothing is planned"],
    ];
    for (const [tool, input, code, message] of cases) {
      expect(await preview(v, tool, input), JSON.stringify(input)).toMatchObject({ ok: false, code, message: expect.stringContaining(message) });
    }
  });

  it("creates, schedules and deletes a layout", async () => {
    const v = await layoutVenue();
    const { output } = await applied(v, "saveLayout", { version: 0, name: "Winter", close: ["P1", "P2"], add: [{ name: "Bar", seats: 2 }], schedules: [{ from: "2030-12-01", until: "2031-03-15", weekdays: [7, 6] }] });
    expect(output.subject.kind).toBe("saved");
    const [winter] = output.view.layouts;
    expect(winter).toMatchObject({ name: "Winter", changes: { closed: ["p1", "p2"], extra: [output.view.extraTables[0].id] } });
    expect(output.view.schedules).toMatchObject([{ layoutId: winter.id, from: "2030-12-01", until: "2031-03-15", days: [6, 7], start: null, end: null }]);

    // Another one goes on top, and what is sent again stays the one it was.
    const kept = output.view.schedules[0];
    const two = await preview(v, "saveLayout", { layout: "Winter", schedules: [{ id: kept.id, from: kept.from, until: kept.until, weekdays: kept.days }, { weekdays: [1], start: "18:00", end: "22:00" }] });
    expect(two.view.schedules).toEqual([expect.objectContaining({ days: [1], start: "18:00" }), kept]);
    expect((await preview(v, "saveLayout", { layout: "Winter", schedules: [] })).view.schedules).toEqual([]);

    const gone = await applied(v, "removeLayout", { version: 1, layout: "Winter" });
    expect(gone.output.view).toMatchObject({ layouts: [], schedules: [], extraTables: [] });
  });

  it("goes back: ends what is on, drops what is planned, and undoes the last change", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [RAIN] });
    await v.choose({ layoutId: "rain", when: { date: DAY } });
    const { choices } = await v.layouts();
    const dropped = await preview(v, "takeBackLayout", { what: "drop_planned", plannedId: choices[0].id });
    expect(dropped).toMatchObject({ subject: { kind: "dropped", choiceId: choices[0].id }, view: { choices: [] } });
    const undone = await preview(v, "takeBackLayout", { what: "undo_last_change" });
    expect(undone.view).toMatchObject({ choices: [], layouts: [{ id: "rain" }], undo: null });
    await v.choose({ layoutId: "rain", when: { now: true, until: null } });
    expect((await preview(v, "takeBackLayout", { what: "end_current" })).view.on).toMatchObject({ layoutId: null, reason: "normal" });
    expect((await v.layouts()).on.layoutId).toBe("rain");
    const { output } = await applied(v, "takeBackLayout", { version: 3, what: "undo_last_change" });
    expect(output.view).toMatchObject({ version: 4, on: { reason: "normal" }, choices: [{ id: choices[0].id }] });
  });

  it("says that a party at an extra table needs another one when the layout goes", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [{ ...RAIN, changes: changes({ extra: ["x1"] }) }], extraTables: [{ id: "x1", name: "Extra 1", seats: 6 }] });
    await v.choose({ layoutId: "rain", when: { date: DAY } });
    const { id } = await v.book({ tables: ["x1"] });
    expect(await preview(v, "removeLayout", { layout: "Rain" })).toMatchObject({ view: { layouts: [], needTable: [{ date: DAY, parties: [{ id }] }] } });
  });
});

describe("the normal floor plan's own tools", () => {
  it("leave the extra tables of a layout alone", async () => {
    const v = await layoutVenue();
    await v.save({ layouts: [{ ...RAIN, changes: changes({ extra: ["x1"] }) }], extraTables: [{ id: "x1", name: "Extra 1", seats: 6 }] });
    const admin = await v.staff("admin", "Ada");
    setAssistantModel(scripted([{ tool: "removeTable", input: { table: "Extra 1" }, id: "rm" }], { text: "No." }));
    const asked = await chat(admin, v.id, [userMessage("remove it")]);
    const done = await chat(admin, v.id, decide(asked.messages, true));
    expect(toolParts(done.assistant)[0].output).toMatchObject({ ok: false, code: "extra_table_of_a_layout" });
    expect((await v.layouts()).extraTables).toHaveLength(1);
  });
});

describe("the instructions", () => {
  it("tell everyone who may change reservations that a layout closes tables, and moving parties does not", () => {
    for (const admin of [true, false]) {
      const text = assistantInstructions({ venueName: "Casa", timezone: "Europe/Madrid", admin, locale: "en", timeFormat: "24h" });
      expect(text).not.toMatch(/rain/i);
    }
    // Said where it is used: by the tool that changes the room.
    const api: VenueApi = { get: unused, post: unused, put: unused, patch: unused, delete: unused };
    const { switchLayout } = layoutTools(layoutProposals({ api, timezone: "Europe/Madrid" }));
    expect(switchLayout.description).toContain("Moving parties away does not close a table");
  });
});
