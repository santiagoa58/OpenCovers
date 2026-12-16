import app from "../src/app";
import { db } from "../src/db/client";
import { services, tables, venues } from "../src/db/schema";
import { addKey } from "../src/lib/api-keys";
import { auth } from "../src/lib/auth";
import type { LayoutChanges } from "../src/lib/layout-room";
import type { LayoutsView } from "../src/lib/layouts";
import { addMembership, type Role } from "../src/lib/memberships";
import { addDays, localDateTime } from "../src/lib/time";
import type { Reply, ReservationBody } from "./api-body";

export const ZONE = "Europe/Madrid";
export const TODAY = localDateTime(new Date(), ZONE).date;
export const DAY = addDays(TODAY, 10);

export const changes = (over: Partial<LayoutChanges> = {}): LayoutChanges => ({ closed: [], extra: [], joins: [], moved: [], ...over });
export const RAIN = { id: "rain", name: "Rain", changes: changes({ closed: ["p1", "p2"] }) };
export const GROUPS = { id: "groups", name: "Big groups", changes: changes({ joins: [{ tables: ["t1", "t2"], seats: 5 }] }) };

let count = 0;

/**
 * Two tables of two inside and two of four on the terrace, dinner from 18:00 to 00:00 every day and visits of two
 * hours. The staff are signed in, because a key may not change a layout.
 */
export async function layoutVenue(venue: Partial<typeof venues.$inferInsert> = {}) {
  const id = `lay-${++count}`;
  await db.insert(venues).values({
    id, name: "Casa", timezone: ZONE, enabled: true, noticeAddress: "casa@example.com", turnTimes: [{ upTo: 1000, minutes: 120 }], ...venue,
  });
  await db.insert(services).values({ venueId: id, name: "dinner", openStart: "18:00", openEnd: "00:00" });
  await db.insert(tables).values([
    { id: "t1", venueId: id, name: "T1", seats: 2 },
    { id: "t2", venueId: id, name: "T2", seats: 2 },
    { id: "p1", venueId: id, name: "P1", seats: 4, zone: "Terrace" },
    { id: "p2", venueId: id, name: "P2", seats: 4, zone: "Terrace" },
  ]);
  await addKey(db, `key-${id}`, "writer", [id], "write");
  const staff = async (role: Role, name: string) => {
    const res = await auth.api.signUpEmail({ body: { name, email: `lay-${++count}@example.com`, password: "password123" }, asResponse: true });
    const { user } = (await res.clone().json()) as { user: { id: string } };
    await addMembership(db, user.id, id, role);
    return { cookie: res.headers.get("set-cookie") as string };
  };
  const ana = await staff("write", "Ana");
  const send = async <T = unknown>(method: string, path: string, body?: unknown, who: Record<string, string> = ana): Promise<Reply<T>> => {
    const res = await app.request(`/v1/venues/${id}${path}`, {
      method,
      headers: { "content-type": "application/json", origin: "http://localhost:3000", "Idempotency-Key": crypto.randomUUID(), ...who },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Reply<T>["body"] };
  };
  const layouts = async () => (await send<LayoutsView>("GET", "/layouts")).body;
  const save = async (body: Record<string, unknown>) =>
    send<LayoutsView>("PUT", "/layouts", { expectedVersion: (await layouts()).version, schedules: [], extraTables: [], ...body });
  const choose = async (body: Record<string, unknown>) =>
    send<LayoutsView>("POST", "/layouts/choices", { expectedVersion: (await layouts()).version, ...body });
  const book = async (body: Record<string, unknown>) => {
    const res = await send<ReservationBody>("POST", "/reservations", { date: DAY, time: "20:00", partySize: 2, ...body });
    if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  };
  return { id, staff, send, layouts, save, choose, book, key: { apikey: `key-${id}` } };
}
