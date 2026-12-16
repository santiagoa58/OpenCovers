import type { Service } from "@/lib/api";
import { minutesOf, type PlanRow } from "@/lib/seating-draft";

/** The filter that shows every party. A service cannot have this name: names carry no NUL. */
export const ALL_DAY = "\0all";

export interface ServiceGroup {
  /** Empty for the parties whose time falls in no service. */
  name: string;
  hours: { from: string; to: string } | null;
  rows: PlanRow[];
}

/** The parties of a day under the service they arrive in, in the order of the day. */
export function groupByService(rows: PlanRow[], services: Service[], date: string): ServiceGroup[] {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
  const today = services.filter((service) => service.days.includes(weekday));
  const opensAt = (time: string) =>
    today.find(({ openStart, openEnd }) => {
      const [at, from, to] = [time, openStart, openEnd].map(minutesOf) as [number, number, number];
      // A service that closes after midnight holds the late evening and the small hours.
      return from <= to ? at >= from && at <= to : at >= from || at <= to;
    });
  const groups = new Map<string, ServiceGroup>();
  for (const row of rows) {
    const service = opensAt(row.time);
    const name = service?.name ?? "";
    const group = groups.get(name) ?? {
      name,
      hours: service ? { from: service.openStart, to: service.openEnd } : null,
      rows: [],
    };
    group.rows.push(row);
    groups.set(name, group);
  }
  return [...groups.values()];
}
