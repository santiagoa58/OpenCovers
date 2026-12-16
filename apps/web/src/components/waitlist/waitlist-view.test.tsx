import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { WaitlistEntry } from "@/lib/api";
import { flushDeferred, setUndoWindow } from "@/lib/deferred";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { WaitlistView } from "./waitlist-view";

function entry(overrides: Partial<WaitlistEntry> = {}): WaitlistEntry {
  return {
    id: "w1",
    venueId: "v1",
    partySize: 2,
    zone: "",
    guestName: "Ana",
    guestContact: "ana@example.com",
    status: "waiting",
    reservationId: null,
    createdAt: new Date(Date.now() - 20 * 60000).toISOString(),
    ...overrides,
  };
}

const LIST = "GET /v1/venues/v1/waitlist";
const TABLES = "GET /v1/venues/v1/tables";
const SEAT = "/v1/venues/v1/waitlist/w1/seat";
const UNSEAT = "/v1/venues/v1/waitlist/w1/unseat";
const REMOVE = "/v1/venues/v1/waitlist/w1/cancel";

describe("WaitlistView", () => {
  let restore: number | null = null;
  afterEach(() => {
    if (restore !== null) setUndoWindow(restore);
    restore = null;
    resetApiMocks();
  });

  /** The removal waits until the test sends it, so the test can look at the screen in between. */
  function holdRemovals() {
    restore = setUndoWindow(0);
  }

  it("says that nobody can be seated yet in a venue without opening hours, and stays quiet otherwise", async () => {
    mockApi({ [LIST]: { body: { entries: [entry()] } }, [TABLES]: { body: { tables: [] } }, "GET /v1/venues/v1/services": { body: { services: [] } } });
    const first = renderWithApp(<WaitlistView venueId="v1" />);
    expect(await screen.findByText("No opening hours yet")).toBeInTheDocument();
    // The party that is waiting is still listed: the note comes on top of the list, not in place of it.
    expect(await screen.findByText("Ana")).toBeInTheDocument();
    first.unmount();

    mockApi({
      [LIST]: { body: { entries: [entry()] } },
      [TABLES]: { body: { tables: [] } },
      "GET /v1/venues/v1/services": { body: { services: [{ id: "s1", name: "dinner", startTime: "19:00", endTime: "23:00", daysOfWeek: [5] }] } },
    });
    renderWithApp(<WaitlistView venueId="v1" />);
    expect(await screen.findByText("Ana")).toBeInTheDocument();
    expect(screen.queryByText("No opening hours yet")).not.toBeInTheDocument();
  });

  it("shows the queue oldest first, who is next and how long each party has waited", async () => {
    mockApi({
      [LIST]: {
        body: {
          entries: [
            entry({ id: "w2", guestName: "Newer", partySize: 4, zone: "Terrace", createdAt: new Date(Date.now() - 5 * 60000).toISOString() }),
            entry({ id: "w1", guestName: "Older", partySize: 3 }),
            entry({ id: "w3", guestName: "", partySize: 1, guestContact: "", createdAt: new Date(Date.now() - 65 * 60000).toISOString() }),
          ],
        },
      },
    });
    renderWithApp(<WaitlistView venueId="v1" />);
    await screen.findByText("Older");
    const rows = screen.getAllByRole("listitem");
    expect(within(rows[0]).getByText("Guest without a name")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Position 1")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Next")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Waiting 1 h 5 min")).toBeInTheDocument();
    expect(rows[0]).toHaveAttribute("data-wait", "long");
    expect(within(rows[1]).getByText("Older")).toBeInTheDocument();
    expect(within(rows[1]).getByText("#2")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Waiting 20 min")).toBeInTheDocument();
    expect(within(rows[1]).getByText("3 guests")).toBeInTheDocument();
    expect(rows[1]).toHaveAttribute("data-wait", "soon");
    expect(within(rows[2]).getByText("Newer")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Prefers Terrace")).toBeInTheDocument();
    expect(rows[2]).toHaveAttribute("data-wait", "ok");

    const summary = within(screen.getByTestId("waitlist-summary"));
    expect(summary.getByText("Parties waiting").nextElementSibling).toHaveTextContent("3");
    expect(summary.getByText("Guests").nextElementSibling).toHaveTextContent("8");
    expect(summary.getByText("Longest wait").nextElementSibling).toHaveTextContent("1 h 5 min");
  });

  it("seats a party at once, says where, and Undo puts the party back in its place", async () => {
    let seated = false;
    const api = mockApi({
      [LIST]: () => ({ body: { entries: seated ? [] : [entry()] } }),
      [TABLES]: { body: { tables: [{ id: "t4", venueId: "v1", name: "T4", capacity: 2, zone: "Room" }] } },
      [`POST ${SEAT}`]: () => {
        seated = true;
        return { body: { id: "r9", status: "seated", tables: ["t4"], partySize: 2, version: 1 } };
      },
      [`POST ${UNSEAT}`]: () => {
        seated = false;
        return { body: { entries: [entry()] } };
      },
    });
    const user = userEvent.setup();
    renderWithApp(<WaitlistView venueId="v1" />);

    await user.click(await screen.findByRole("button", { name: "Seat Ana" }));
    expect(await screen.findByText("Ana is seated at T4")).toBeInTheDocument();
    expect(api.calls("POST", SEAT)).toHaveLength(1);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Seat Ana" })).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Ana is back on the waitlist, in the same place")).toBeInTheDocument();
    const unseats = api.calls("POST", UNSEAT);
    expect(unseats).toHaveLength(1);
    expect(unseats[0].headers["Idempotency-Key"]).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Seat Ana" })).toBeInTheDocument();
  });

  it("says when a seat can no longer be undone", async () => {
    mockApi({
      [LIST]: { body: { entries: [entry()] } },
      [`POST ${SEAT}`]: { body: { id: "r9", status: "seated", tables: [], partySize: 2, version: 1 } },
      [`POST ${UNSEAT}`]: { status: 409, body: { code: "invalid_transition", message: "no" } },
    });
    const user = userEvent.setup();
    renderWithApp(<WaitlistView venueId="v1" />);
    await user.click(await screen.findByRole("button", { name: "Seat Ana" }));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText(/This seat can no longer be undone/)).toBeInTheDocument();
  });

  it("removes a party without a question: the row goes at once and the request waits for Undo", async () => {
    holdRemovals();
    const api = mockApi({
      [LIST]: { body: { entries: [entry(), entry({ id: "w2", guestName: "Bo", createdAt: new Date().toISOString() })] } },
      [`POST ${REMOVE}`]: { body: { entries: [entry({ id: "w2", guestName: "Bo", createdAt: new Date().toISOString() })] } },
    });
    const user = userEvent.setup();
    renderWithApp(<WaitlistView venueId="v1" />);

    await user.click(await screen.findByRole("button", { name: "Remove Ana from the waitlist" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Ana")).not.toBeInTheDocument();
    expect(await screen.findByText("Removed Ana from the waitlist")).toBeInTheDocument();
    // The party that was second is next now, and the totals follow.
    expect(within(screen.getAllByRole("listitem")[0]).getByText("Next")).toBeInTheDocument();
    expect(within(screen.getByTestId("waitlist-summary")).getByText("Parties waiting").nextElementSibling).toHaveTextContent("1");
    expect(api.calls("POST", REMOVE)).toHaveLength(0);

    await flushDeferred();
    expect(api.calls("POST", REMOVE)).toHaveLength(1);
    expect(screen.queryByText("Ana")).not.toBeInTheDocument();
  });

  it("keeps the party when Undo is pressed: nothing is sent", async () => {
    holdRemovals();
    const api = mockApi({ [LIST]: { body: { entries: [entry()] } } });
    const user = userEvent.setup();
    renderWithApp(<WaitlistView venueId="v1" />);

    await user.click(await screen.findByRole("button", { name: "Remove Ana from the waitlist" }));
    expect(screen.queryByText("Ana")).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Ana")).toBeInTheDocument();
    expect(await screen.findByText("Ana stays on the waitlist")).toBeInTheDocument();
    await flushDeferred();
    expect(api.writes()).toHaveLength(0);
  });

  it("puts the party back and says so when the removal is refused", async () => {
    holdRemovals();
    mockApi({
      [LIST]: { body: { entries: [entry()] } },
      [`POST ${REMOVE}`]: { status: 500, body: {} },
    });
    const user = userEvent.setup();
    renderWithApp(<WaitlistView venueId="v1" />);
    await user.click(await screen.findByRole("button", { name: "Remove Ana from the waitlist" }));
    expect(screen.queryByText("Ana")).not.toBeInTheDocument();
    await flushDeferred();
    expect(await screen.findByText("Ana")).toBeInTheDocument();
  });

  it("explains an empty waitlist and offers to add a party from there", async () => {
    mockApi({ [LIST]: { body: { entries: [] } } });
    const user = userEvent.setup();
    renderWithApp(<WaitlistView venueId="v1" />);
    expect(await screen.findByText("No one is waiting")).toBeInTheDocument();
    const add = screen.getAllByRole("button", { name: "Add party" });
    expect(add).toHaveLength(2);
    await user.click(add[1]);
    expect(await screen.findByRole("dialog", { name: "Add to waitlist" })).toBeInTheDocument();
  });
});
