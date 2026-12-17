import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { apiKeys, guests, waitlist } from "../src/db/schema";
import { appPath } from "../src/lib/assistant/app-paths";
import { CONTRACT_FILE } from "../src/lib/assistant/contract";
import { fitted, MAX_ANSWER_CHARS } from "../src/lib/assistant/fit";
import { setAssistantModel } from "../src/lib/assistant/model";
import { redact } from "../src/lib/assistant/redact";
import { assistantToolApproval, assistantTools, offeredTools, READ_TOOLS, WRITE_TOOLS } from "../src/lib/assistant/tools";
import { layoutProposals } from "../src/lib/assistant/layout-proposals";
import type { VenueApi } from "../src/lib/assistant/venue-api";
import { chat, decide, scripted, sentToModel, toolParts, userMessage } from "./assistant-helpers";
import { layoutVenue } from "./layout-helpers";

const EMAIL = "lucia.private@example.com";
const PHONE = "+34600999888";

type Output = Record<string, unknown> & { ok: boolean; code?: string; data?: unknown; private?: string[] };

beforeAll(async () => {
  await migrateDb();
  await db.execute(sql`TRUNCATE TABLE venues, "user" RESTART IDENTITY CASCADE`);
});
afterEach(() => setAssistantModel(null));

/** The model calls one tool; answers the tool's output as the model got it, and everything the model was sent. */
async function readsWith(who: { cookie: string }, venueId: string, tool: string, input: unknown) {
  const model = scripted([{ tool, input }], { text: "Done." });
  setAssistantModel(model);
  const turn = await chat(who, venueId, [userMessage("look it up")]);
  return { output: toolParts(turn.assistant)[0]?.output as Output, sent: sentToModel(model) };
}

/** The model proposes one changeApp call; answers the card and the conversation, for deciding it. */
async function proposes(who: { cookie: string }, venueId: string, ...requests: Record<string, unknown>[]) {
  setAssistantModel(scripted([{ tool: "changeApp", input: { summary: "Do it.", requests }, id: `call-${crypto.randomUUID()}` }], { text: "Done." }));
  const asked = await chat(who, venueId, [userMessage("do it")]);
  return { card: toolParts(asked.assistant)[0], messages: asked.messages };
}

async function decided(who: { cookie: string }, venueId: string, messages: Parameters<typeof decide>[0], approved: boolean) {
  const done = await chat(who, venueId, decide(messages, approved));
  return toolParts(done.assistant)[0];
}

describe("the general tools", () => {
  it("are offered as reads and one write, and the read role gets no write", () => {
    expect(READ_TOOLS).toEqual(expect.arrayContaining(["readApp", "describeApp"]));
    expect(WRITE_TOOLS).toContain("changeApp");
    expect(assistantToolApproval({ toolCall: { toolName: "readApp" } })).toBe("not-applicable");
    expect(assistantToolApproval({ toolCall: { toolName: "changeApp" } })).toBe("user-approval");
    const refuse = async () => ({ ok: false as const, code: "x" });
    const api: VenueApi = { get: refuse, post: refuse, put: refuse, patch: refuse, delete: refuse };
    const tools = assistantTools({ api, today: "2026-12-17", layouts: layoutProposals({ api, timezone: "Europe/Madrid" }) });
    expect(offeredTools(tools, "read")).toEqual(expect.arrayContaining(["readApp", "describeApp"]));
    expect(offeredTools(tools, "read")).not.toContain("changeApp");
    expect(offeredTools(tools, "write")).toContain("changeApp");
  });

  it("read a route no specific tool covers, without a guest's contact or guest id", async () => {
    const v = await layoutVenue();
    const admin = await v.staff("admin", "Owner");
    const booked = await v.book({ guest: { name: "Lucía Prieto", contact: EMAIL } });
    await v.book({ time: "21:00", guest: { name: "Pablo Ruiz", contact: PHONE } });
    const [guest] = await db.select().from(guests).where(eq(guests.venueId, v.id));
    const guestId = String(guest?.id);

    const listed = await readsWith(admin, v.id, "readApp", { path: "/guests", query: { limit: 1 } });
    expect(listed.output.ok).toBe(true);
    expect(JSON.stringify(listed.output.data)).toMatch(/Lucía Prieto|Pablo Ruiz/);
    expect(listed.output.private).toEqual(expect.arrayContaining(["email", "phone", "id", "nextCursor"]));
    const one = await readsWith(admin, v.id, "readApp", { path: `/reservations/${booked.id}` });
    expect(JSON.stringify(one.output.data)).toContain("Lucía Prieto");
    const audit = await readsWith(admin, v.id, "readApp", { path: "/audit" });
    expect(audit.output).toMatchObject({ ok: true, data: { entries: [] } });
    for (const { sent } of [listed, one, audit]) {
      for (const secret of [EMAIL, PHONE, guestId]) expect(sent).not.toContain(secret);
    }
  });

  it("refuse a path that leaves the restaurant, and say a screen-only route is done on its screen", async () => {
    const v = await layoutVenue();
    const admin = await v.staff("admin", "Owner");
    for (const path of ["/../../venues/x/tables", "//evil.example/x", "/tables?limit=1", "/tables%2F..%2Fx", "https://evil.example", "tables", "/a/./b", "/a\\b"]) {
      expect(appPath(path)).toEqual({ ok: false, code: "invalid_path" });
    }
    expect(appPath("/services/Late dinner")).toEqual({ ok: true, path: "/services/Late%20dinner" });
    const escaped = await readsWith(admin, v.id, "readApp", { path: "/../other/tables" });
    expect(escaped.output).toEqual({ ok: false, code: "invalid_path" });
    for (const path of ["/webhooks", "/keys", "/invitations", "/online-booking/rotate-key", "/reservations/r1/self-service-link", "/erasure", "/assistant/models"]) {
      expect(appPath(path)).toMatchObject({ ok: false, code: "only_on_screen" });
    }
    const denied = await readsWith(admin, v.id, "readApp", { path: "/webhooks" });
    expect(denied.output).toMatchObject({ ok: false, code: "only_on_screen" });
  });

  it("refuse a screen-only change at once, with no card to approve, and make nothing", async () => {
    const v = await layoutVenue();
    const admin = await v.staff("admin", "Owner");
    const before = (await db.select().from(apiKeys)).length;
    const { card } = await proposes(admin, v.id, { method: "POST", path: "/keys", body: { name: "x" } });
    expect(card?.state).toBe("output-available");
    expect(card?.output).toMatchObject({ ok: false, code: "only_on_screen" });
    expect(appPath("/blocklist")).toMatchObject({ ok: false, code: "only_on_screen" });
    expect((await db.select().from(apiKeys)).length).toBe(before);
  });

  it("change: waits for approval, writes once when approved, not again when the approval comes twice, nothing when dismissed", async () => {
    const v = await layoutVenue();
    const ana = await v.staff("write", "Ana");
    const queue = () => db.select().from(waitlist).where(eq(waitlist.venueId, v.id));
    const { card, messages } = await proposes(ana, v.id, { method: "POST", path: "/waitlist", body: { partySize: 2, guest: { name: "Leo" } } });
    expect(card?.state).toBe("approval-requested");
    expect(await queue()).toHaveLength(0);

    const first = await decided(ana, v.id, messages, true);
    expect(first?.output).toMatchObject({ ok: true });
    await decided(ana, v.id, messages, true);
    expect(await queue()).toHaveLength(1);

    const other = await proposes(ana, v.id, { method: "POST", path: "/waitlist", body: { partySize: 3, guest: { name: "Mia" } } });
    const dismissed = await decided(ana, v.id, other.messages, false);
    expect(dismissed?.state).toBe("output-denied");
    expect(await queue()).toHaveLength(1);
  });

  it("change: many requests are one card and one approval, sent in order, and one refused does not stop the rest", async () => {
    const v = await layoutVenue();
    const ana = await v.staff("write", "Ana");
    const queue = () => db.select().from(waitlist).where(eq(waitlist.venueId, v.id));
    const add = (name: string, partySize: number) => ({ method: "POST", path: "/waitlist", body: { partySize, guest: { name } } });
    const { card, messages } = await proposes(ana, v.id, add("Leo", 2), add("Nobody", 0), add("Mia", 3));
    expect(card?.state).toBe("approval-requested");
    expect(await queue()).toHaveLength(0);

    const part = await decided(ana, v.id, messages, true);
    expect(part?.output).toMatchObject({ ok: true, done: 2, refused: 1, data: [{ ok: true }, { ok: false }, { ok: true }] });
    await decided(ana, v.id, messages, true);
    expect(await queue()).toHaveLength(2);

    const mixed = await proposes(ana, v.id, add("Zoe", 2), { method: "POST", path: "/keys", body: { name: "x" } });
    expect(mixed.card?.output).toMatchObject({ ok: false, code: "only_on_screen" });
    expect(await queue()).toHaveLength(2);
  });

  it("change: answers with the values it replaced, so reversing it has something exact to put back", async () => {
    const v = await layoutVenue();
    const admin = await v.staff("admin", "Owner");
    const { messages } = await proposes(admin, v.id, { method: "PUT", path: "/online-booking", body: { maxPartySize: 10 } });
    const part = await decided(admin, v.id, messages, true);
    expect(part?.output).toMatchObject({ ok: true, before: { maxPartySize: 8 } });
  });

  it("change: an admin-only route answers forbidden to a member who is not an admin", async () => {
    const v = await layoutVenue();
    const ana = await v.staff("write", "Ana");
    const { messages } = await proposes(ana, v.id, { method: "POST", path: "/services", body: { name: "lunch", openStart: "12:00", openEnd: "16:00" } });
    const part = await decided(ana, v.id, messages, true);
    expect(part?.output).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("reach nothing of another restaurant", async () => {
    const v = await layoutVenue();
    const other = await layoutVenue();
    const theirs = await other.book({ guest: { name: "Not Yours" } });
    const admin = await v.staff("admin", "Owner");
    const read = await readsWith(admin, v.id, "readApp", { path: `/reservations/${theirs.id}` });
    expect(read.output).toMatchObject({ ok: false, code: "reservation_not_found" });
    expect(read.sent).not.toContain("Not Yours");
  });

  it("describe: lists the restaurant's routes without the screen-only ones, and describes one with its body", async () => {
    const v = await layoutVenue();
    const admin = await v.staff("admin", "Owner");
    const listed = await readsWith(admin, v.id, "describeApp", {});
    const routes = (listed.output as unknown as { routes: { method: string; path: string }[] }).routes;
    expect(routes).toContainEqual(expect.objectContaining({ method: "GET", path: "/audit" }));
    expect(routes).toContainEqual(expect.objectContaining({ method: "POST", path: "/reservations/{reservationId}/modify" }));
    expect(routes.some((route) => /webhooks|invitations|erasure|assistant|self-service-link|rotate-key/.test(route.path))).toBe(false);

    const one = await readsWith(admin, v.id, "describeApp", { path: "/reservations/abc/modify" });
    const [operation] = (one.output as unknown as { data: { method: string; body: { properties: Record<string, unknown> } }[] }).data;
    expect(operation?.method).toBe("POST");
    expect(Object.keys(operation?.body.properties ?? {})).toEqual(expect.arrayContaining(["date", "time", "partySize"]));
    expect(JSON.stringify(operation)).not.toContain("$ref\":\"#/");
  });
});

describe("redact", () => {
  it("removes contacts, consent, guest ids and secrets at any depth, and any value that holds one", () => {
    const { value, removed } = redact({
      guests: [{ id: "guest-0001", name: "Ana", email: "a@example.com", phone: null, lastVisitAt: "x" }],
      nextCursor: "venue:123:guest-0001",
      reservation: { id: "res-1", guest: { name: "Ana", contact: "+34600", guestId: "guest-0001", consent: "granted" }, ownerPrincipal: "user:9" },
      online: { bookingKey: "pk_secret_value", Token: "t0k3n", enabled: true },
      members: [{ userId: "u-1", name: "Bea", email: "bea@example.com", role: "admin" }],
    });
    expect(value).toEqual({
      guests: [{ name: "Ana", lastVisitAt: "x" }],
      reservation: { id: "res-1", guest: { name: "Ana" } },
      online: { enabled: true },
      members: [{ userId: "u-1", name: "Bea", role: "admin" }],
    });
    expect(removed).toEqual(["Token", "bookingKey", "consent", "contact", "email", "guestId", "id", "nextCursor", "ownerPrincipal", "phone"]);
  });
});

describe("fitted", () => {
  it("keeps a short answer, and cuts the longest list of a long one and says by how much", () => {
    expect(fitted({ a: [1, 2] })).toEqual({ data: { a: [1, 2] } });
    const rows = Array.from({ length: 2000 }, (_, index) => ({ id: `row-${index}`, text: "x".repeat(40) }));
    const cut = fitted({ total: 2000, rows }) as { data: { rows: unknown[] }; cut: string; shown: number; of: number; list: string };
    expect(cut.list).toBe("rows");
    expect(cut.of).toBe(2000);
    expect(cut.shown).toBe(cut.data.rows.length);
    expect(cut.shown).toBeLessThan(2000);
    expect(JSON.stringify(cut.data).length).toBeLessThanOrEqual(MAX_ANSWER_CHARS);
    expect(cut.cut).toMatch(/query parameters/);
    const text = fitted({ big: "y".repeat(MAX_ANSWER_CHARS * 2) }) as { data: string };
    expect(text.data.length).toBe(MAX_ANSWER_CHARS);
  });
});

describe("the contract in production", () => {
  it("is copied into the API image at the path the assistant reads it from", () => {
    const dockerfile = readFileSync(new URL("../Dockerfile", import.meta.url), "utf8");
    expect(dockerfile).toContain("COPY docs/contract/openapi.yaml docs/contract/openapi.yaml");
    expect(CONTRACT_FILE.pathname.endsWith("/docs/contract/openapi.yaml")).toBe(true);
    expect(readFileSync(CONTRACT_FILE, "utf8")).toContain("openapi:");
  });
});
