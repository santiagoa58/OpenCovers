import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import type { Reservation } from "@/lib/api";
import { flushDeferred, setUndoWindow } from "@/lib/deferred";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { useAgenda } from "./use-agenda";
import { useReservationActions } from "./use-reservation-actions";

const DATE = "2026-11-20";

function reservation(overrides: Partial<Reservation> = {}): Reservation {
  return {
    id: "r1",
    venueId: "v1",
    date: DATE,
    time: "20:00",
    service: "dinner",
    partySize: 2,
    status: "booked",
    version: 3,
    bookedVia: "staff",
    guest: { name: "Jane Doe" },
    rating: 4,
    commentary: "Window seat",
    tables: ["t1"],
    ...overrides,
  };
}

const AGENDA = "GET /v1/venues/v1/agenda";
const CANCEL = "/v1/venues/v1/reservations/r1/cancel";
const MODIFY = "/v1/venues/v1/reservations/r1/modify";

function Harness({ target = reservation() }: { target?: Reservation }) {
  const { data } = useAgenda("v1", DATE);
  const actions = useReservationActions("v1");
  return (
    <div>
      <ul>
        {(data?.reservations ?? []).map((r) => (
          <li key={r.id}>
            {r.guest.name}: {r.status}
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => void actions.cancel(target)}>
        cancel
      </button>
      <button type="button" onClick={() => void actions.setStatus(target, "seated")}>
        seat
      </button>
      <button type="button" onClick={() => void actions.setTables(target, ["t2"])}>
        assign
      </button>
      <button type="button" onClick={() => void actions.setTables(target, [])}>
        clear
      </button>
      <button type="button" onClick={() => actions.announceCreated(target, "Reservation created")}>
        created
      </button>
      <button type="button" onClick={() => actions.announceEdited(target, "Reservation updated")}>
        edited
      </button>
    </div>
  );
}

describe("useReservationActions", () => {
  let restore: number | null = null;
  afterEach(() => {
    if (restore !== null) setUndoWindow(restore);
    restore = null;
    resetApiMocks();
  });
  const hold = () => {
    restore = setUndoWindow(0);
  };

  it("shows a cancel at once and sends it only when the window for Undo closes", async () => {
    hold();
    let cancelled = false;
    const api = mockApi({
      [AGENDA]: () => ({ body: { reservations: [reservation({ status: cancelled ? "cancelled" : "booked" })] } }),
      [`POST ${CANCEL}`]: () => {
        cancelled = true;
        return { body: reservation({ status: "cancelled" }) };
      },
    });
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await screen.findByText("Jane Doe: booked");

    await user.click(screen.getByRole("button", { name: "cancel" }));
    expect(screen.getByText("Jane Doe: cancelled")).toBeInTheDocument();
    expect(await screen.findByText("Cancelled Jane Doe's reservation")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(api.calls("POST", CANCEL)).toHaveLength(0);

    await flushDeferred();
    expect(api.calls("POST", CANCEL)).toHaveLength(1);
    expect(await screen.findByText("Jane Doe: cancelled")).toBeInTheDocument();
  });

  it("keeps the reservation when Undo is pressed: the server never hears of the cancel", async () => {
    hold();
    const api = mockApi({ [AGENDA]: { body: { reservations: [reservation()] } } });
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await screen.findByText("Jane Doe: booked");

    await user.click(screen.getByRole("button", { name: "cancel" }));
    expect(screen.getByText("Jane Doe: cancelled")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Jane Doe: booked")).toBeInTheDocument();
    expect(await screen.findByText("Jane Doe's reservation is kept")).toBeInTheDocument();
    await flushDeferred();
    expect(api.writes()).toHaveLength(0);
  });

  it("keeps showing the cancel while it waits, even when the list is fetched again", async () => {
    hold();
    mockApi({ [AGENDA]: { body: { reservations: [reservation()] } } });
    const user = userEvent.setup();
    const { queryClient } = renderWithApp(<Harness />);
    await screen.findByText("Jane Doe: booked");
    await user.click(screen.getByRole("button", { name: "cancel" }));
    // The server still says booked: nothing was sent.
    await queryClient.refetchQueries({ queryKey: ["agenda", "v1"] });
    expect(screen.getByText("Jane Doe: cancelled")).toBeInTheDocument();
    expect(screen.queryByText("Jane Doe: booked")).not.toBeInTheDocument();
  });

  it("puts the reservation back and says so when the cancel is refused", async () => {
    hold();
    mockApi({
      [AGENDA]: { body: { reservations: [reservation()] } },
      [`POST ${CANCEL}`]: { status: 500, body: {} },
    });
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await screen.findByText("Jane Doe: booked");
    await user.click(screen.getByRole("button", { name: "cancel" }));
    await flushDeferred();
    expect(await screen.findByText("Jane Doe: booked")).toBeInTheDocument();
    expect(await screen.findByText(/Jane Doe's reservation could not be cancelled/)).toBeInTheDocument();
  });

  it("sends a waiting cancel before another change to the same reservation", async () => {
    hold();
    const api = mockApi({
      [AGENDA]: { body: { reservations: [reservation()] } },
      [`POST ${CANCEL}`]: { body: reservation({ status: "cancelled" }) },
      "POST /v1/venues/v1/reservations/r1/status": { status: 409, body: { code: "invalid_transition", message: "no" } },
    });
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await screen.findByText("Jane Doe: booked");
    await user.click(screen.getByRole("button", { name: "cancel" }));
    await user.click(screen.getByRole("button", { name: "seat" }));
    await waitFor(() => expect(api.writes().length).toBeGreaterThanOrEqual(2));
    expect(api.writes().map((w) => w.path)).toEqual([CANCEL, "/v1/venues/v1/reservations/r1/status"]);
  });

  it("offers Undo for a first table: the party goes back to having none", async () => {
    const api = mockApi({
      [AGENDA]: { body: { reservations: [] } },
      [`POST ${MODIFY}`]: { body: reservation() },
    });
    const user = userEvent.setup();
    renderWithApp(<Harness target={reservation({ tables: [] })} />);
    await user.click(screen.getByRole("button", { name: "assign" }));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(api.calls("POST", MODIFY)).toHaveLength(2));
    expect(api.calls("POST", MODIFY).map((c) => c.body)).toEqual([{ tables: ["t2"] }, { tables: [] }]);
    expect(await screen.findByText("Table assignment removed")).toBeInTheDocument();
  });

  it("offers no Undo for the first table of a seated party, which must hold one", async () => {
    mockApi({
      [AGENDA]: { body: { reservations: [] } },
      [`POST ${MODIFY}`]: { body: reservation() },
    });
    const user = userEvent.setup();
    renderWithApp(<Harness target={reservation({ tables: [], status: "seated" })} />);
    await user.click(screen.getByRole("button", { name: "assign" }));
    await screen.findByText("Tables assigned");
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  it("undoes a new reservation by cancelling it", async () => {
    const api = mockApi({
      [AGENDA]: { body: { reservations: [] } },
      [`POST ${CANCEL}`]: { body: reservation({ status: "cancelled" }) },
    });
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await user.click(screen.getByRole("button", { name: "created" }));
    expect(await screen.findByText("Reservation created")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(api.calls("POST", CANCEL)).toHaveLength(1));
    expect(await screen.findByText("Booking undone. It is cancelled.")).toBeInTheDocument();
  });

  it("undoes an edit by writing the previous values back", async () => {
    const api = mockApi({
      [AGENDA]: { body: { reservations: [] } },
      [`POST ${MODIFY}`]: { body: reservation() },
    });
    const user = userEvent.setup();
    renderWithApp(<Harness />);
    await user.click(screen.getByRole("button", { name: "edited" }));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(api.calls("POST", MODIFY)).toHaveLength(1));
    expect(api.calls("POST", MODIFY)[0].body).toEqual({
      date: DATE,
      time: "20:00",
      partySize: 2,
      tables: ["t1"],
      guest: { name: "Jane Doe" },
      rating: 4,
      commentary: "Window seat",
    });
    expect(await screen.findByText("Changes undone")).toBeInTheDocument();
  });
});
