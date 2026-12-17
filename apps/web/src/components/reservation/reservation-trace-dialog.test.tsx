import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { Reservation } from "@/lib/api";
import type { ReservationTraceDto } from "@/lib/reservation-trace";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { AgendaView } from "@/components/agenda/agenda-view";
import { ReservationTraceDialog } from "./reservation-trace-dialog";

const reservation: Reservation = {
  id: "r1",
  venueId: "v1",
  date: "2026-11-20",
  time: "20:30",
  service: "dinner",
  partySize: 2,
  status: "cancelled",
  version: 3,
  bookedVia: "widget",
  guest: { name: "Jane Doe", contact: "jane@example.com", consent: "unknown" },
};

const TRACE = "GET /v1/venues/v1/reservations/r1/trace";

const widgetTrace: ReservationTraceDto = {
  reservationId: "r1",
  entries: [
    { eventId: "10", type: "created", version: 1, occurredAt: "2026-11-19T18:00:00.000Z", idempotencyKey: "key-create", channel: "widget", actor: null, recorded: true },
    { eventId: "11", type: "modified", version: 2, occurredAt: "2026-11-19T18:05:00.000Z", idempotencyKey: "key-modify", channel: "widget", actor: null, recorded: true },
    { eventId: "12", type: "cancelled", version: 3, occurredAt: "2026-11-19T18:10:00.000Z", idempotencyKey: null, channel: "widget", actor: null, recorded: true },
  ],
};

describe("ReservationTraceDialog", () => {
  afterEach(resetApiMocks);

  it("shows where a booking came from and each event with its version and key", async () => {
    mockApi({ [TRACE]: { body: widgetTrace } });
    renderWithApp(<ReservationTraceDialog venueId="v1" reservation={reservation} onOpenChange={() => {}} />);

    const events = within(await screen.findByRole("list", { name: "Changes" })).getAllByRole("listitem");
    expect(events).toHaveLength(3);
    expect(within(events[0]).getByText("Online booking")).toBeInTheDocument();
    expect(within(events[0]).getByText(/A guest/)).toBeInTheDocument();
    expect(within(events[0]).getByText("Booked")).toBeInTheDocument();
    // The version and the key are for whoever debugs: they are folded away until asked for.
    expect(within(events[0]).queryByText("Change number 1")).not.toBeInTheDocument();
    await userEvent.click(within(events[0]).getByRole("button", { name: "Technical details" }));
    expect(within(events[0]).getByText("Change number 1")).toBeInTheDocument();
    expect(within(events[0]).getByText("key-create")).toBeInTheDocument();
    expect(within(events[1]).getByText("Changed")).toBeInTheDocument();
    expect(within(events[2]).getByText("Cancelled")).toBeInTheDocument();
    expect(within(events[2]).queryByText(/Reference code/)).not.toBeInTheDocument();
  });

  it("shows each entry's own channel and actor, MCP apart from API", async () => {
    const at = "2026-11-19T18:00:00.000Z";
    const entry = (eventId: string, type: string, extra: object) => ({
      eventId, type, version: Number(eventId), occurredAt: at, idempotencyKey: null, ...extra,
    });
    mockApi({
      [TRACE]: {
        body: {
          reservationId: "r1",
          entries: [
            entry("1", "created", { channel: "mcp", actor: "key_0123456789ab", recorded: true }),
            entry("2", "modified", { channel: "api", actor: "key_ba9876543210", recorded: true }),
            entry("3", "modified", { channel: "staff", actor: "Marta Chef", recorded: true }),
            entry("4", "seated", { channel: "staff", actor: null, recorded: true }),
            entry("5", "cancelled", { channel: "widget", actor: null, recorded: true }),
          ],
        },
      },
    });
    renderWithApp(<ReservationTraceDialog venueId="v1" reservation={reservation} onOpenChange={() => {}} />);

    const items = within(await screen.findByRole("list", { name: "Changes" })).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("An AI agent · Key key_0123456789ab");
    expect(items[1]).toHaveTextContent("Another app · Key key_ba9876543210");
    expect(items[2]).toHaveTextContent("In OpenCovers · Marta Chef");
    expect(items[3]).toHaveTextContent("In OpenCovers · A team member");
    expect(items[4]).toHaveTextContent("Online booking · A guest");
    expect(screen.queryByText(/API or MCP/)).not.toBeInTheDocument();
  });

  it("reads an entry without a stored origin as inferred or unknown, and an older server's entries as unknown", async () => {
    const at = "2026-11-19T18:00:00.000Z";
    mockApi({
      [TRACE]: {
        body: {
          reservationId: "r1",
          entries: [
            { eventId: "1", type: "created", version: 1, occurredAt: at, idempotencyKey: null, channel: "staff", actor: null, recorded: false },
            { eventId: "2", type: "modified", version: 2, occurredAt: at, idempotencyKey: null, channel: null, actor: null, recorded: false },
            { eventId: "3", type: "cancelled", version: 3, occurredAt: at, idempotencyKey: null },
          ],
        },
      },
    });
    renderWithApp(<ReservationTraceDialog venueId="v1" reservation={reservation} onOpenChange={() => {}} />);

    const items = within(await screen.findByRole("list", { name: "Changes" })).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("In OpenCovers, probably");
    expect(items[0]).not.toHaveTextContent("A team member");
    expect(items[1]).toHaveTextContent("Unknown source");
    expect(items[2]).toHaveTextContent("Unknown source");
  });

  it("says there are no events when none are kept", async () => {
    mockApi({ [TRACE]: { body: { ...widgetTrace, entries: [] } } });
    renderWithApp(<ReservationTraceDialog venueId="v1" reservation={reservation} onOpenChange={() => {}} />);
    expect(await screen.findByText(/No history for this reservation/)).toBeInTheDocument();
  });

  it("shows an event type it does not know under its own name", async () => {
    mockApi({
      [TRACE]: {
        body: {
          ...widgetTrace,
          entries: [{ eventId: "1", type: "moved", version: 1, occurredAt: "2026-11-19T18:00:00.000Z", idempotencyKey: null }],
        },
      },
    });
    renderWithApp(<ReservationTraceDialog venueId="v1" reservation={reservation} onOpenChange={() => {}} />);

    expect(await screen.findByText("moved")).toBeInTheDocument();
  });

  it("shows a loading state, then an error with a retry that recovers", async () => {
    let calls = 0;
    mockApi({
      [TRACE]: () => (++calls === 1 ? { status: 404, body: { code: "reservation_not_found" } } : { body: widgetTrace }),
    });
    const user = userEvent.setup();
    renderWithApp(<ReservationTraceDialog venueId="v1" reservation={reservation} onOpenChange={() => {}} />);

    expect(screen.getByRole("status", { name: "Loading the history…" })).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("This reservation no longer exists.");

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findAllByText("Online booking")).toHaveLength(3);
  });
});

describe("opening the trace from the agenda", () => {
  afterEach(resetApiMocks);

  it("opens the trace of a widget booking from the row menu with the keyboard", async () => {
    const api = mockApi({
      "GET /v1/venues/v1/agenda": { body: { reservations: [reservation] } },
      "GET /v1/venues/v1/tables": { body: { tables: [] } },
      [TRACE]: { body: widgetTrace },
    });
    const user = userEvent.setup();
    renderWithApp(<AgendaView venueId="v1" />);

    const row = (await screen.findByText("Jane Doe")).closest("[data-slot=reservation-row]") as HTMLElement;
    within(row).getByRole("button", { name: /^More actions for Jane Doe at .*$/ }).focus();
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("menuitem", { name: "See history" }));

    const dialog = await screen.findByRole("dialog", { name: "Reservation history" });
    expect(await within(dialog).findAllByText("Online booking")).toHaveLength(3);
    expect(api.calls("GET", "/v1/venues/v1/reservations/r1/trace")).toHaveLength(1);
  });
});
