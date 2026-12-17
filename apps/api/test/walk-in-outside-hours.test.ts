import { beforeAll, describe, expect, it } from "vitest";
import app from "../src/app";
import { db } from "../src/db/client";
import { migrateDb } from "../src/db/migrate";
import { services, tables, venues } from "../src/db/schema";
import { addKey } from "../src/lib/api-keys";
import { auth } from "../src/lib/auth";
import { addMembership } from "../src/lib/memberships";
import { toTime } from "../src/lib/time";
import type { ReservationBody } from "./api-body";

let count = 0;

beforeAll(async () => {
  await migrateDb();
});

/** A UTC venue whose only hours open three hours from now, so now is outside them. */
async function closedNow() {
  const id = `walkin-hours-${Date.now()}-${++count}`;
  const now = new Date();
  const opens = (now.getUTCHours() * 60 + now.getUTCMinutes() + 180) % (24 * 60);
  const start = opens - (opens % 15);
  await db.insert(venues).values({ enabled: true, noticeAddress: "notices@example.com", id, timezone: "UTC" });
  await db.insert(services).values([{ venueId: id, name: "dinner", openStart: toTime(start), openEnd: toTime((start + 120) % (24 * 60)) }]);
  await db.insert(tables).values([{ venueId: id, id: "t1", name: "T1", seats: 4 }]);
  await addKey(db, `key-${id}`, "writer", [id], "write");
  const res = await auth.api.signUpEmail({ body: { name: "Owner", email: `${id}@example.com`, password: "password123" }, asResponse: true });
  const { user } = (await res.clone().json()) as { user: { id: string } };
  await addMembership(db, user.id, id, "write");
  const walkIn = async (who: Record<string, string>) => {
    const answer = await app.request(`/v1/venues/${id}/reservations/walk-in`, {
      method: "POST",
      headers: { "content-type": "application/json", "Idempotency-Key": crypto.randomUUID(), ...who },
      body: JSON.stringify({ partySize: 2 }),
    });
    return { status: answer.status, body: (await answer.json()) as ReservationBody & { code?: string } };
  };
  return { staff: { Cookie: res.headers.get("set-cookie") ?? "" }, key: { apikey: `key-${id}` }, walkIn };
}

describe("a walk-in is the staff's decision", () => {
  it("seats a member's walk-in when the restaurant is not open, filed under the nearest hours", async () => {
    const v = await closedNow();
    const seated = await v.walkIn(v.staff);
    expect(seated.status).toBe(200);
    expect(seated.body).toMatchObject({ status: "seated", service: "dinner" });
    expect(seated.body.tables).toEqual(["t1"]);
  });

  it("still holds a key's walk-in to the opening hours", async () => {
    const v = await closedNow();
    expect(await v.walkIn(v.key)).toMatchObject({ status: 400, body: { code: "outside_hours" } });
  });
});
