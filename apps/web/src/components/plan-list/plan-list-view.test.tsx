import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_ADVANCE_DAYS_MAX } from "@/lib/booking-policy";
import { shiftIso, toIsoDate, todayIso } from "@/lib/date";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { planKey, useSeatingStore } from "@/stores/seating-store";
import { PlanListView } from "./plan-list-view";

const TOMORROW = shiftIso(todayIso(), 1);
const LATER = shiftIso(todayIso(), 9);
const party = (id: string, date: string, partySize: number, tables: string[], status = "booked") => ({
  id,
  date,
  time: "20:00",
  service: "Dinner",
  partySize,
  status,
  version: 1,
  guest: { name: id },
  tables,
});

function setup(reservations: unknown[]) {
  const api = mockApi({ "GET /v1/venues/v1/reservations/search": { body: { reservations } } });
  renderWithApp(<PlanListView venueId="v1" />);
  return { api, user: userEvent.setup() };
}

describe("PlanListView", () => {
  beforeEach(() => useSeatingStore.setState({ entries: {} }));
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    resetApiMocks();
  });

  it("lists the days with reservations, with what is booked and how many parties have no table", async () => {
    setup([party("a", TOMORROW, 4, ["T1"]), party("b", TOMORROW, 2, []), party("c", LATER, 6, ["T2"]), party("d", LATER, 2, [], "cancelled")]);
    const list = await screen.findByRole("list", { name: "Days to plan" });
    const rows = within(list).getAllByRole("button");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/^Tomorrow · /);
    expect(rows[0]).toHaveTextContent("2 reservations · 6 guests");
    expect(rows[0]).toHaveTextContent("1 party without a table");
    expect(rows[1]).toHaveTextContent("1 reservation · 6 guests");
    expect(rows[1]).not.toHaveTextContent("without a table");
    expect(rows[1]).not.toHaveTextContent("not saved");
  });

  it("asks for the days from today to the furthest day a booking can be taken for, without a limit of its own", async () => {
    const { api } = setup([]);
    await screen.findByText("Nothing booked ahead");
    const asked = api.calls("GET", "/v1/venues/v1/reservations/search")[0];
    expect(asked?.path).toContain(`dateStart=${todayIso()}`);
    expect(asked?.path).toContain(`dateEnd=${shiftIso(todayIso(), MAX_ADVANCE_DAYS_MAX + 1)}`);
  });

  it("opens the plan of the day that is tapped", async () => {
    const { user } = setup([party("a", TOMORROW, 4, [])]);
    await user.click(await screen.findByRole("button", { name: /Tomorrow/ }));
    expect(new URLSearchParams(window.location.search).get("plan")).toBe(TOMORROW);
  });

  it("shows the changes kept on this device, also for a day with nothing booked", async () => {
    useSeatingStore.getState().edit(planKey("v1", LATER), (plan) => ({ ...plan, edits: { x: { version: 1, tables: ["T1"] } } }));
    useSeatingStore.getState().edit(planKey("other", LATER), (plan) => ({ ...plan, edits: { x: { version: 1, tables: ["T1"] } } }));
    setup([]);
    const row = await screen.findByRole("button", { name: /0 reservations/ });
    expect(row).toHaveTextContent("1 change not saved");
    expect(screen.getAllByRole("button", { name: /reservations/ })).toHaveLength(1);
  });

  it("says when nothing is booked ahead, and still offers to plan a day", async () => {
    setup([]);
    expect(await screen.findByText("Nothing booked ahead")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Day to plan" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Plan this day" })).toBeEnabled();
  });

  it("plans today unless another day is picked", async () => {
    const { user } = setup([]);
    await screen.findByText("Nothing booked ahead");
    expect(screen.getByText(/^Today · /)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Plan this day" }));
    expect(new URLSearchParams(window.location.search).get("plan")).toBe(todayIso());
  });

  it("plans the day picked in the calendar", async () => {
    const { user } = setup([]);
    await screen.findByText("Nothing booked ahead");
    const now = new Date();
    const picked = new Date(now.getFullYear(), now.getMonth() + 1, 15);
    await user.click(screen.getByRole("button", { name: "Day to plan" }));
    await user.click(await screen.findByRole("button", { name: "Next month" }));
    await user.click(await screen.findByRole("button", { name: /15/ }));
    await user.click(screen.getByRole("button", { name: "Plan this day" }));
    await waitFor(() => expect(new URLSearchParams(window.location.search).get("plan")).toBe(toIsoDate(picked)));
  });

  it("does not offer to plan a day that is over", async () => {
    const { user } = setup([]);
    await screen.findByText("Nothing booked ahead");
    await user.click(screen.getByRole("button", { name: "Day to plan" }));
    await user.click(await screen.findByRole("button", { name: "Previous month" }));
    await user.click(await screen.findByRole("button", { name: /15/ }));
    expect(screen.getByRole("button", { name: "Plan this day" })).toBeDisabled();
    expect(screen.getByText("A day that is over can't be planned. Pick today or a later day.")).toBeInTheDocument();
  });
});
