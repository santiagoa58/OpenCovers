import app from "../src/app";
import { db } from "../src/db/client";
import { services, tables, venues } from "../src/db/schema";
import { addKey } from "../src/lib/api-keys";
import type { AppliedPlan, PlanAnswer, Reply, ReservationBody } from "./api-body";

let venueCount = 0;
let keyCount = 0;

export interface Room {
  id: string;
  seats: number;
  zone?: string;
}

/** A venue of its own, so one test never sees the reservations of another. Dinner is 19:00 to 23:00, every 15 minutes. */
export async function seatingVenue(name: string, room: Room[], venue: Partial<typeof venues.$inferInsert> = {}) {
  const id = `${name}-${++venueCount}`;
  await db.insert(venues).values({ enabled: true, noticeAddress: "notices@example.com", id, timezone: "Europe/Madrid", ...venue });
  await db.insert(services).values([{ venueId: id, name: "dinner", openStart: "19:00", openEnd: "23:00" }]);
  if (room.length) await db.insert(tables).values(room.map((t) => ({ venueId: id, name: t.id.toUpperCase(), zone: "", ...t })));
  await addKey(db, `write-${id}`, "writer", [id], "write");
  await addKey(db, `read-${id}`, "reader", [id], "read");

  const send = async <T = unknown>(path: string, body?: unknown, key = `seat-${++keyCount}`, apikey = `write-${id}`): Promise<Reply<T>> => {
    const res = await app.request(`/v1/venues/${id}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { apikey, "content-type": "application/json", "Idempotency-Key": key },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Reply<T>["body"] };
  };
  const book = async (body: Record<string, unknown>) => {
    const res = await send<ReservationBody>("/reservations", body);
    if (res.status !== 200) throw new Error(`${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  };
  return {
    id,
    send,
    book,
    check: (body: unknown) => send<PlanAnswer>("/seating-plan/check", body),
    apply: (body: unknown, key?: string) => send<AppliedPlan>("/seating-plan", body, key),
    read: async (reservation: string) => (await send<ReservationBody>(`/reservations/${reservation}`)).body,
  };
}
