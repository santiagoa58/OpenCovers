import { simulateReadableStream, type UIMessage } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { addKey } from "../src/lib/api-keys";
import { setAssistantModel } from "../src/lib/assistant/model";
import { addMembership } from "../src/lib/memberships";

// The limiter reads its settings when the app module loads, so they are set before the import.
const SETTINGS = {
  RATE_LIMIT: "on",
  RATE_LIMIT_ASSISTANT_USER: "3/5m",
  RATE_LIMIT_ASSISTANT_VENUE: "5/5m",
  RATE_LIMIT_VENUE_CREATION: "1000/1h",
};
Object.assign(process.env, SETTINGS);

const { default: app } = await import("../src/app");
const { auth } = await import("../src/lib/auth");

afterAll(() => {
  for (const name of Object.keys(SETTINGS)) delete process.env[name];
});

interface Account {
  id: string;
  cookie: string;
}

async function signUp(): Promise<Account> {
  const res = await auth.api.signUpEmail({
    body: { name: "Staff", email: `staff-${crypto.randomUUID()}@example.com`, password: "password123" },
    asResponse: true,
  });
  const body = await res.json();
  return { id: body.user.id, cookie: res.headers.get("set-cookie") ?? "" };
}

function send(who: Account | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return app.request(path, {
    method,
    headers: {
      ...(who ? { cookie: who.cookie } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function makeVenue(owner: Account): Promise<string> {
  const made = await send(owner, "POST", "/v1/venues", { name: "Casa Ana", timezone: "Europe/Madrid" });
  expect(made.status).toBe(201);
  return (await made.json()).venue.id as string;
}

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

/** A model that answers every call with one short text, and counts the calls it was sent. */
function talkative() {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start" as const, id: "text-1" },
          { type: "text-delta" as const, id: "text-1", delta: "Hi" },
          { type: "text-end" as const, id: "text-1" },
          { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
        ],
      }),
    }),
  });
}

const hello = (): UIMessage[] => [{ id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text: "hello" }] }];

/** One turn of the chat, read to its end so the model call it made has happened. */
async function turn(who: Account | null, venueId: string, body: unknown = { id: "chat-1", messages: hello() }) {
  const res = await send(who, "POST", `/v1/venues/${venueId}/assistant/chat`, body);
  const raw = await res.text();
  return { status: res.status, raw, headers: res.headers };
}

async function turns(n: number, who: Account, venueId: string, body?: unknown) {
  const out: number[] = [];
  for (let i = 0; i < n; i += 1) out.push((await turn(who, venueId, body)).status);
  return out;
}

let model: MockLanguageModelV4;

beforeAll(async () => {
  await migrateDb();
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.VERCEL_OIDC_TOKEN;
  delete process.env.VERCEL;
  await db.execute(
    sql`TRUNCATE TABLE sent_emails, waitlist, events, tombstones, idempotency_keys, table_allocations, reservations, guest_audit, guests, invitations, account, session, verification, "user", venue_memberships, grants, api_keys, services, tables, venues RESTART IDENTITY CASCADE`,
  );
});

afterEach(() => {
  setAssistantModel(null);
});

function withModel() {
  model = talkative();
  setAssistantModel(model);
}

describe("C83 the assistant chat has a budget per person and per venue", () => {
  it("refuses a person past their budget with 429 rate_limited and a Retry-After, and calls no model", async () => {
    withModel();
    const ana = await signUp();
    const venueId = await makeVenue(ana);
    expect(await turns(3, ana, venueId)).toEqual([200, 200, 200]);
    expect(model.doStreamCalls).toHaveLength(3);

    const refused = await turn(ana, venueId);
    expect(refused.status).toBe(429);
    expect(JSON.parse(refused.raw)).toEqual({ code: "rate_limited", message: expect.any(String), retryable: true });
    const wait = Number(refused.headers.get("retry-after"));
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(300);
    expect(model.doStreamCalls).toHaveLength(3);
  });

  it("counts the person, not the venue they are in or the address they call from", async () => {
    withModel();
    const ana = await signUp();
    const first = await makeVenue(ana);
    const second = await makeVenue(ana);
    expect(await turns(2, ana, first)).toEqual([200, 200]);
    expect(await turns(2, ana, second)).toEqual([200, 429]);

    // A colleague in the same venue, from the same address, still has a whole budget.
    const luis = await signUp();
    await addMembership(db, luis.id, first, "write");
    expect(await turns(3, luis, first)).toEqual([200, 200, 200]);
  });

  it("refuses a venue whose people have spent its budget together, and no other venue", async () => {
    withModel();
    const owner = await signUp();
    const busy = await makeVenue(owner);
    const quiet = await makeVenue(owner);
    const people = [await signUp(), await signUp(), await signUp()];
    for (const person of people) {
      await addMembership(db, person.id, busy, "write");
      await addMembership(db, person.id, quiet, "write");
    }
    expect(await turns(2, people[0]!, busy)).toEqual([200, 200]);
    expect(await turns(2, people[1]!, busy)).toEqual([200, 200]);
    expect(await turns(2, people[2]!, busy)).toEqual([200, 429]);
    expect(model.doStreamCalls).toHaveLength(5);

    // The refusal by the venue's budget did not spend the person's own: two turns remain for another venue.
    expect(await turns(3, people[2]!, quiet)).toEqual([200, 200, 429]);
  });

  it("limits the chat and nothing else: the person's other calls go through", async () => {
    withModel();
    const ana = await signUp();
    const venueId = await makeVenue(ana);
    expect(await turns(4, ana, venueId)).toEqual([200, 200, 200, 429]);

    expect((await send(ana, "GET", `/v1/venues/${venueId}/assistant`)).status).toBe(200);
    expect((await send(ana, "GET", `/v1/venues/${venueId}/assistant/models`)).status).toBe(200);
    expect((await send(ana, "GET", "/v1/venues")).status).toBe(200);
    const config = await send(ana, "GET", `/v1/venues/${venueId}/config`);
    expect(config.status).toBe(200);
  });

  it("does not spend a turn on a request that is refused before the model is called", async () => {
    const ana = await signUp();
    const venueId = await makeVenue(ana);

    // No model on this instance: 503.
    expect(await turns(4, ana, venueId)).toEqual([503, 503, 503, 503]);

    withModel();
    // A body that is not a conversation: 400. A model the list does not have: 409.
    expect(await turns(4, ana, venueId, { nonsense: true })).toEqual([400, 400, 400, 400]);
    const unknownModel = { id: "chat-1", messages: hello(), model: "example/not-a-model" };
    expect(await turns(4, ana, venueId, unknownModel)).toEqual([409, 409, 409, 409]);
    expect(model.doStreamCalls).toHaveLength(0);

    expect(await turns(4, ana, venueId)).toEqual([200, 200, 200, 429]);
  });

  it("does not count callers the route refuses anyway", async () => {
    withModel();
    const ana = await signUp();
    const venueId = await makeVenue(ana);
    const reader = await signUp();
    await addMembership(db, reader.id, venueId, "read");
    const stranger = await signUp();
    await addKey(db, "chat-limit-admin-key", "chat-limit", [venueId], "admin");

    for (let i = 0; i < 6; i += 1) {
      expect((await turn(null, venueId)).status).toBe(401);
      expect((await turn(reader, venueId)).status).toBe(403);
      expect((await turn(stranger, venueId)).status).toBe(404);
      const byKey = await app.request(`/v1/venues/${venueId}/assistant/chat`, {
        method: "POST",
        headers: { apikey: "chat-limit-admin-key", "content-type": "application/json" },
        body: JSON.stringify({ id: "chat-1", messages: hello() }),
      });
      expect(byKey.status).toBe(403);
    }
    expect(model.doStreamCalls).toHaveLength(0);

    // The venue's budget of five is untouched: two people can still spend it.
    const luis = await signUp();
    await addMembership(db, luis.id, venueId, "write");
    expect(await turns(3, ana, venueId)).toEqual([200, 200, 200]);
    expect(await turns(3, luis, venueId)).toEqual([200, 200, 429]);
  });
});
