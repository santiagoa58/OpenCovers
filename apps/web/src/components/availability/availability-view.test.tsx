import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { NavigationProvider } from "@/components/layout/navigation";
import { AvailabilityView } from "./availability-view";
import { pastSlotCount } from "./slot-math";

const ROUTE = "GET /v1/venues/v1/availability";

const EXPLAIN = "GET /v1/venues/v1/availability/explain";

const AVAILABILITY = {
  dinner: [
    { time: "20:00", available: true, type: "standard" },
    { time: "20:15", available: false, type: "standard" },
    { time: "20:30", available: true, type: "standard" },
  ],
};

function setup() {
  const api = mockApi({
    [ROUTE]: { body: { availability: AVAILABILITY } },
    "GET /v1/venues/v1/tables": { body: { tables: [] } },
  });
  renderWithApp(<AvailabilityView venueId="v1" />);
  return { api, user: userEvent.setup() };
}

function setup2(explain: { status?: number; body?: unknown } = {
  body: {
    available: false,
    reasons: [{ code: "no_suitable_table", message: "No table fits 2 guests.", details: {} }],
    nearest: ["20:30", "20:45"],
  },
}) {
  const api = mockApi({
    [ROUTE]: { body: { availability: AVAILABILITY } },
    "GET /v1/venues/v1/tables": { body: { tables: [] } },
    [EXPLAIN]: explain,
  });
  renderWithApp(<AvailabilityView venueId="v1" />);
  return { api, user: userEvent.setup() };
}

describe("AvailabilityView", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    resetApiMocks();
  });

  it("lists each service's slots, counts the free ones and keeps the taken ones clickable", async () => {
    setup();
    expect(await screen.findByRole("heading", { name: "dinner" })).toBeInTheDocument();
    // Times are counted, not tables, and a full time says so in words as well as in colour.
    expect(screen.getByText("2 of 3 times free")).toBeInTheDocument();
    expect(screen.getByText("20:00 – 20:30")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "20:00" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "20:15, not free" })).toBeEnabled();
    expect(screen.getByRole("list", { name: "What the colors mean" })).toHaveTextContent("Not free, tap to see why");
  });

  it("asks again for the new party size when another size is tapped", async () => {
    const { api, user } = setup();
    await screen.findByRole("heading", { name: "dinner" });
    expect(screen.getByRole("radio", { name: "2 guests" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "3 guests" }));
    await waitFor(() =>
      expect(api.requests.some((r) => r.path.includes("partySize=3"))).toBe(true),
    );
    expect(screen.getByRole("radio", { name: "3 guests" })).toBeChecked();
  });

  it("takes a party over eight from a number field and never goes below one guest", async () => {
    const { api, user } = setup();
    await screen.findByRole("heading", { name: "dinner" });
    await user.click(screen.getByRole("radio", { name: "9 guests or more" }));
    const field = screen.getByRole("spinbutton", { name: "Party size" });
    expect(field).toHaveValue(9);
    await user.click(screen.getByRole("button", { name: "One guest more" }));
    await waitFor(() => expect(api.requests.some((r) => r.path.includes("partySize=10"))).toBe(true));
    await user.click(screen.getByRole("radio", { name: "1 guest" }));
    expect(new URLSearchParams(window.location.search).get("party")).toBe("1");
  });

  it("puts the services in the order of the day, whatever order the server lists them in", async () => {
    mockApi({
      [ROUTE]: { body: { availability: {
        dinner: [{ time: "20:00", available: true, type: "standard" }],
        breakfast: [{ time: "08:00", available: true, type: "standard" }],
        lunch: [{ time: "13:00", available: true, type: "standard" }],
      } } },
    });
    renderWithApp(<AvailabilityView venueId="v1" />);
    await screen.findByRole("heading", { name: "dinner" });
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["breakfast", "lunch", "dinner"]);
  });

  it("marks a free time whose service is nearly at its pacing limit", async () => {
    mockApi({
      [ROUTE]: { body: { availability: AVAILABILITY } },
      "GET /v1/venues/v1/pacing": { body: { pacing: [{ service: "dinner", slots: [
        { time: "20:00", capacity: 50, covers: 44 },
        { time: "20:30", capacity: 50, covers: 10 },
      ] }] } },
    });
    renderWithApp(<AvailabilityView venueId="v1" />);
    expect(await screen.findByRole("button", { name: "20:00, nearly full" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "20:30" })).toBeInTheDocument();
  });

  it("opens the new reservation dialog for the chosen time", async () => {
    const { user } = setup();
    await user.click(await screen.findByRole("button", { name: "20:30" }));
    expect(await screen.findByText("New reservation")).toBeInTheDocument();
  });

  it("explains an unavailable slot with the reasons and the nearest free times", async () => {
    const { api, user } = setup2();
    await user.click(await screen.findByRole("button", { name: "20:15, not free" }));
    expect(await screen.findByText("Why 20:15 isn't free")).toBeInTheDocument();
    expect(await screen.findByText("No free table fits this party at that time. Try another time.")).toBeInTheDocument();
    expect(screen.getByText("Nearest free times")).toBeInTheDocument();
    const req = api.requests.find((r) => r.path.includes("/availability/explain"));
    expect(req?.path).toContain("time=20:15");
    expect(req?.path).toContain("partySize=2");
    expect(req?.path).toContain("date=");
  });

  it("opens the new reservation dialog when a nearest time is picked", async () => {
    const { user } = setup2();
    await user.click(await screen.findByRole("button", { name: "20:15, not free" }));
    await user.click(await screen.findByRole("button", { name: "20:45" }));
    expect(await screen.findByText("New reservation")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText("Why 20:15 isn't free")).not.toBeInTheDocument(),
    );
  });

  it("shows an error line when the explanation cannot be loaded", async () => {
    const { user } = setup2({ status: 500, body: { code: "internal" } });
    await user.click(await screen.findByRole("button", { name: "20:15, not free" }));
    expect(await screen.findByText("Couldn't load the reasons. Tap the time again.")).toBeInTheDocument();
  });

  it("does not ask for an explanation when a free slot is clicked", async () => {
    const { api, user } = setup2();
    await user.click(await screen.findByRole("button", { name: "20:30" }));
    expect(await screen.findByText("New reservation")).toBeInTheDocument();
    expect(api.requests.some((r) => r.path.includes("/availability/explain"))).toBe(false);
  });

  it("says the day is closed when no opening hours cover it, without claiming the venue has none", async () => {
    mockApi({
      [ROUTE]: { body: { availability: {} } },
      "GET /v1/venues/v1/services": { body: { services: [{ id: "s1", name: "dinner", startTime: "19:00", endTime: "23:00", daysOfWeek: [5, 6] }] } },
    });
    renderWithApp(<AvailabilityView venueId="v1" />);
    expect(await screen.findByText("Closed this day")).toBeInTheDocument();
    expect(screen.queryByText("No opening hours yet")).not.toBeInTheDocument();
  });

  it("lets an admin add opening hours in place when the venue has none, and reads the times again", async () => {
    const api = mockApi({
      [ROUTE]: { body: { availability: {} } },
      "GET /v1/venues/v1/services": { body: { services: [] } },
      "POST /v1/venues/v1/services": { status: 201, body: { id: "s1", name: "dinner", startTime: "12:00", endTime: "16:00", daysOfWeek: [0, 1, 2, 3, 4, 5, 6] } },
    });
    renderWithApp(
      <NavigationProvider value={{ goTo: vi.fn(), role: "admin" }}>
        <AvailabilityView venueId="v1" />
      </NavigationProvider>,
    );
    const user = userEvent.setup();
    expect(await screen.findByText("No opening hours yet")).toBeInTheDocument();
    const before = api.calls("GET", "/v1/venues/v1/availability").length;

    await user.click(screen.getByRole("button", { name: "Add opening hours" }));
    const form = await screen.findByRole("dialog");
    await user.type(within(form).getByLabelText("Name"), "dinner");
    // The form's own wording belongs to Settings, so its send button is found by what it is, not by its name.
    const send = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!send) throw new Error("The opening hours form has no send button");
    await user.click(send);

    await waitFor(() => expect(api.calls("POST", "/v1/venues/v1/services")).toHaveLength(1));
    // The form closes and the screen asks again for what the new hours make bookable.
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(api.calls("GET", "/v1/venues/v1/availability").length).toBeGreaterThan(before));
    expect(api.calls("GET", "/v1/venues/v1/services").length).toBeGreaterThan(1);
  });

  it("tells someone who cannot add opening hours that an admin has to", async () => {
    mockApi({ [ROUTE]: { body: { availability: {} } }, "GET /v1/venues/v1/services": { body: { services: [] } } });
    renderWithApp(
      <NavigationProvider value={{ goTo: vi.fn(), role: "write" }}>
        <AvailabilityView venueId="v1" />
      </NavigationProvider>,
    );
    expect(await screen.findByText("Nothing can be booked until an admin adds the opening hours.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add opening hours" })).not.toBeInTheDocument();
  });

  describe("the way back", () => {
    afterEach(() => window.history.replaceState(null, "", "/"));

    function open(search: string) {
      window.history.replaceState(null, "", search);
      mockApi({ [ROUTE]: { body: { availability: AVAILABILITY } }, "GET /v1/venues/v1/tables": { body: { tables: [] } } });
      const goTo = vi.fn();
      renderWithApp(
        <NavigationProvider value={{ goTo, role: "admin" }}>
          <AvailabilityView venueId="v1" />
        </NavigationProvider>,
      );
      return { goTo, user: userEvent.setup() };
    }

    it("is titled for what it does and leads back to the floor plan by default", async () => {
      const { goTo, user } = open("/?view=availability");
      expect(screen.getByRole("heading", { level: 1, name: "Free times" })).toBeInTheDocument();
      expect(screen.getByText("Every time a party of 2 can be booked on this day. Tap one to book it.")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Back to Floor" }));

      expect(goTo).toHaveBeenCalledExactlyOnceWith("floor");
    });

    it("leads back to the screen it was opened from", async () => {
      const { goTo, user } = open("/?view=availability&from=agenda");
      await user.click(screen.getByRole("button", { name: "Back to Agenda" }));
      expect(goTo).toHaveBeenCalledExactlyOnceWith("agenda");
    });

    it("falls back to the floor plan when the address names a screen that is not one", async () => {
      open("/?view=availability&from=nowhere");
      expect(screen.getByRole("button", { name: "Back to Floor" })).toBeInTheDocument();
    });

    it("books from a free time without offering a link back to itself", async () => {
      const { user } = open("/?view=availability");
      await user.click(await screen.findByRole("button", { name: "20:00" }));
      const form = await screen.findByRole("dialog");
      expect(within(form).queryByRole("button", { name: "See all free times" })).not.toBeInTheDocument();
    });
  });

  it("restores party size and date from the address and writes new selections there", async () => {
    window.history.replaceState(null, "", "/?view=availability&date=2026-11-20&party=4");
    const { user } = setup();
    expect(await screen.findByRole("heading", { name: "dinner" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "4 guests" })).toBeChecked();
    expect(screen.getByLabelText("Date")).toHaveValue("2026-11-20");
    await user.click(screen.getByRole("radio", { name: "5 guests" }));
    expect(new URLSearchParams(window.location.search).get("party")).toBe("5");
  });

  describe("today's times that have gone by", () => {
    afterEach(() => vi.useRealTimers());

    function setupAt(instant: string, date: string) {
      // Only the date is faked: the timers stay real, so clicks and waits behave as usual.
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(instant));
      window.history.replaceState(null, "", `/?view=availability&date=${date}`);
      mockApi({ [ROUTE]: { body: { availability: AVAILABILITY } }, "GET /v1/venues/v1/tables": { body: { tables: [] } } });
      renderWithApp(<AvailabilityView venueId="v1" timezone="UTC" />);
      return userEvent.setup();
    }

    it("folds them away, counts only what is still ahead and shows them on request", async () => {
      const user = setupAt("2026-11-20T20:20:00Z", "2026-11-20");
      expect(await screen.findByRole("button", { name: "20:30" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "20:00" })).not.toBeInTheDocument();
      expect(screen.getByText("1 of 1 times free")).toBeInTheDocument();
      const fold = screen.getByRole("button", { name: "Show 2 earlier times" });
      expect(fold).toHaveAttribute("aria-expanded", "false");
      await user.click(fold);
      expect(screen.getByRole("button", { name: "20:00" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Hide 2 earlier times" })).toHaveAttribute("aria-expanded", "true");
    });

    it("says a service is finished when every time has gone by", async () => {
      setupAt("2026-11-20T22:00:00Z", "2026-11-20");
      expect(await screen.findByText("Over for today")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Show 3 earlier times" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "20:30" })).not.toBeInTheDocument();
    });

    it("folds nothing on another day", async () => {
      setupAt("2026-11-20T22:00:00Z", "2026-11-21");
      expect(await screen.findByRole("button", { name: "20:00" })).toBeInTheDocument();
      expect(screen.getByText("2 of 3 times free")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /earlier time/ })).not.toBeInTheDocument();
    });

    it("keeps the small hours of a service that runs past midnight", () => {
      const slot = (time: string) => ({ time, available: true, type: "standard" as const });
      expect(pastSlotCount([slot("23:30"), slot("23:45"), slot("00:00"), slot("00:15")], "23:50")).toBe(2);
      expect(pastSlotCount([slot("23:30"), slot("00:00")], "00:10")).toBe(0);
      expect(pastSlotCount([slot("20:00")], null)).toBe(0);
    });
  });
});
