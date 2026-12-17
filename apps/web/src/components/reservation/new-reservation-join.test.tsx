import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { useUiStore } from "@/stores/ui-store";
import { NewReservationDialog } from "./new-reservation-dialog";

const table = (id: string, name: string, zone: string) => ({ id, name, seats: 4, zone, shape: "round", posX: 0, posY: 0, rotation: 0 });
const TABLES = [table("t1", "T1", "Terrace"), table("t4", "T4", "Terrace"), table("t5", "T5", "Terrace")];
const CREATE = "POST /v1/venues/v1/reservations";
const NO_SINGLE = { status: 409, body: { code: "no_suitable_table", details: { joinable: ["t4", "t5"] } } };
/** The engine joins nothing by itself: it refuses a booking with no tables, and takes one that names them. */
const joinsOnlyWhenAsked = (req: { body: unknown }) => ((req.body as { tables?: string[] }).tables ? { body: { id: "r1", tables: ["t4", "t5"] } } : NO_SINGLE);

function setup(create: Parameters<typeof mockApi>[0][string] = joinsOnlyWhenAsked, tables = TABLES) {
  const api = mockApi({
    "GET /v1/venues/v1/tables": { body: { tables } },
    "GET /v1/venues/v1/tables/availability": { body: { tables: tables.map((t) => ({ id: t.id, available: true })) } },
    [CREATE]: create,
  });
  const onOpenChange = vi.fn();
  renderWithApp(<NewReservationDialog venueId="v1" date="2026-11-20" time="20:30" partySize={6} open onOpenChange={onOpenChange} />);
  return { api, onOpenChange, user: userEvent.setup() };
}

async function refusedAlert(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /^(Book table|Reservar mesa)$/ }));
  await waitFor(() => expect(document.querySelector("[data-slot=inline-alert]")).not.toBeNull());
  return document.querySelector("[data-slot=inline-alert]") as HTMLElement;
}

describe("a booking no single table seats", () => {
  afterEach(() => {
    resetApiMocks();
    useUiStore.setState({ locale: "en" });
  });

  it("says so and offers the tables to join, the tables to pick and another time, and books nothing yet", async () => {
    const { api, user } = setup();
    const alert = await refusedAlert(user);

    expect(alert).toHaveTextContent("No single table seats 6 guests");
    expect(alert).toHaveTextContent("Terrace has free tables next to each other. Nothing is booked yet.");
    const buttons = within(alert).getAllByRole("button").map((button) => button.textContent);
    expect(buttons).toEqual(["Join T4 and T5", "Pick tables", "Pick another time"]);
    expect(api.calls("POST", "/v1/venues/v1/reservations")).toHaveLength(1);
  });

  it("treats the refusal as an answer: the app writes nothing to the console", async () => {
    const spies = (["error", "warn", "log"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
    try {
      const { user } = setup();
      await refusedAlert(user);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("books exactly the named tables when the join is tapped", async () => {
    const { api, onOpenChange, user } = setup();
    const alert = await refusedAlert(user);
    await user.click(within(alert).getByRole("button", { name: "Join T4 and T5" }));

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    const calls = api.calls("POST", "/v1/venues/v1/reservations");
    expect(calls).toHaveLength(2);
    expect(calls[1]?.body).toMatchObject({ partySize: 6, tables: ["t4", "t5"] });
  });

  it("opens the picker with nothing chosen for me", async () => {
    const { user } = setup();
    const alert = await refusedAlert(user);
    await user.click(within(alert).getByRole("button", { name: "Pick tables" }));
    expect(await screen.findByRole("button", { name: /^T1, 4 seats, / })).toBeInTheDocument();
    expect(document.querySelector("[data-slot=inline-alert]")).toBeNull();
  });

  it("names no area when the venue has none, and speaks Spanish in Spanish", async () => {
    useUiStore.setState({ locale: "es" });
    const { user } = setup(NO_SINGLE, TABLES.map((t) => ({ ...t, zone: "" })));
    const alert = await refusedAlert(user);
    expect(alert).toHaveTextContent("Ninguna mesa tiene sitio para 6 personas");
    expect(alert).toHaveTextContent("Se pueden unir mesas libres que estén juntas");
    expect(within(alert).getByRole("button", { name: "Unir T4 y T5" })).toBeInTheDocument();
  });

  it("keeps the old way out when the refusal names no tables", async () => {
    const { user } = setup({ status: 409, body: { code: "no_suitable_table" } });
    const alert = await refusedAlert(user);
    expect(alert).toHaveTextContent("No free table at 20:30");
    expect(within(alert).queryByRole("button", { name: /^Join/ })).not.toBeInTheDocument();
  });
});
