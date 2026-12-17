import { list, record, reservationView, tableView, type TableView } from "./views";
import { refusedBooking } from "./refused-booking";
import type { VenueAnswer, VenueApi } from "./venue-api";

/** What the tools share within one request: the venue's API, today, and the lookups they all use. */
export function createToolEnv({ api, today, timezone }: { api: VenueApi; today: string; timezone?: string }) {
  let catalog: Promise<TableView[]> | undefined;
  const tableCatalog = () =>
    (catalog ??= api.get("/tables").then((answer) => (answer.ok ? list(record(answer.data).tables).map(tableView) : [])));

  /** Table ids for what the model sent: an id stays, an exact table name becomes its id, anything else is left for the API to refuse. */
  async function tableIds(values: string[] | undefined): Promise<string[] | undefined> {
    if (!values) return undefined;
    const known = await tableCatalog();
    return values.map((value) => {
      if (known.some((table) => table.id === value)) return value;
      const wanted = value.trim().toLowerCase();
      return known.find((table) => table.name.trim().toLowerCase() === wanted)?.id ?? value;
    });
  }

  async function reservationAnswer(answer: VenueAnswer) {
    if (!answer.ok) return refusedBooking(answer, await tableCatalog());
    return { ok: true as const, reservation: reservationView(answer.data, await tableCatalog(), timezone) };
  }

  /** The names of the opening hours the restaurant has now. A reservation keeps the name of hours that were removed. */
  async function hoursNow(): Promise<Set<string> | { code: string }> {
    const answer = await api.get("/services");
    return answer.ok
      ? new Set(list(record(answer.data).services).map((service) => String(record(service).name ?? "")))
      : { code: answer.code };
  }

  return { api, today, timezone, tableCatalog, tableIds, reservationAnswer, hoursNow };
}

export type ToolEnv = ReturnType<typeof createToolEnv>;
