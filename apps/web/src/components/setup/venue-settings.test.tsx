import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@/components/ui/sonner";
import type { Role } from "@/lib/api";
import { ThemeProvider } from "@/lib/theme-provider";
import { hasUnsavedSettings } from "./use-unsaved-guard";
import { VenueSettings } from "./venue-settings";

const CONFIG = {
  enabled: true,
  noticeAddress: "owner@example.com",
  notificationsEnabled: true,
  resendConfigured: true,
  fromEmail: "reservas@example.com",
  slotIntervalMinutes: 30,
  leadTimeMinutes: 60,
  lastSeatingOffsetMinutes: 45,
  overbookingCeiling: 0,
  turnTimes: [{ upTo: 1000, minutes: 90 }],
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function mockApi(putResponse: () => Response) {
  const puts: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PUT") {
        puts.push(JSON.parse(String(init.body)));
        return putResponse();
      }
      return json(CONFIG);
    }),
  );
  return puts;
}

function renderSettings(role?: Role) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return Object.assign(
    render(
      <QueryClientProvider client={client}>
        <ThemeProvider>
          <VenueSettings venueId="v1" role={role} />
          <Toaster />
        </ThemeProvider>
      </QueryClientProvider>,
    ),
    { client },
  );
}

async function ceilingInput() {
  const input = await screen.findByLabelText("Extra guests without a table");
  await waitFor(() => expect(screen.getByLabelText("Offer a time every")).toHaveValue(30));
  return input;
}

describe("VenueSettings overbooking ceiling", () => {
  afterEach(() => {
    toast.dismiss();
    vi.unstubAllGlobals();
  });

  it("explains the setting in plain words", async () => {
    mockApi(() => json(CONFIG));
    renderSettings("admin");

    await ceilingInput();
    expect(screen.getByText(/at one time without a table/)).toBeInTheDocument();
    expect(screen.getByText(/0\s+turns overbooking off/)).toBeInTheDocument();
    expect(screen.getByText(/needs a table before it can be seated/)).toBeInTheDocument();
  });

  it("saves the ceiling together with the other booking rules, and nothing that belongs to another card", async () => {
    const user = userEvent.setup();
    const puts = mockApi(() => json({ ...CONFIG, overbookingCeiling: 6 }));
    renderSettings("admin");

    const input = await ceilingInput();
    await user.clear(input);
    await user.type(input, "6");
    await user.click(screen.getByRole("button", { name: "Save booking rules" }));

    await waitFor(() => expect(puts).toHaveLength(1));
    // The email and the outside bookings of the venue have their own cards; the server keeps what is not sent.
    expect(puts[0]).toEqual({
      slotIntervalMinutes: 30,
      leadTimeMinutes: 60,
      lastSeatingOffsetMinutes: 45,
      overbookingCeiling: 6,
      turnTimes: [{ upTo: 1000, minutes: 90 }],
    });
    expect(await screen.findByText("Booking rules saved")).toBeInTheDocument();
  });

  it("counts what is typed and not saved as something that would be lost by leaving", async () => {
    const user = userEvent.setup();
    mockApi(() => json({ ...CONFIG, overbookingCeiling: 6 }));
    renderSettings("admin");

    const input = await ceilingInput();
    expect(hasUnsavedSettings()).toBe(false);
    await user.clear(input);
    await user.type(input, "6");
    expect(hasUnsavedSettings()).toBe(true);
    await user.click(screen.getByRole("button", { name: "Save booking rules" }));
    await waitFor(() => expect(hasUnsavedSettings()).toBe(false));
  });

  it("sends 0 when the ceiling is left at its default", async () => {
    const user = userEvent.setup();
    const puts = mockApi(() => json(CONFIG));
    renderSettings("admin");

    await ceilingInput();
    await user.click(screen.getByRole("button", { name: "Save booking rules" }));

    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toMatchObject({ overbookingCeiling: 0 });
  });

  it.each(["1001", "-1", "2.5", ""])("does not send an invalid ceiling (%s)", async (value) => {
    const user = userEvent.setup();
    const puts = mockApi(() => json(CONFIG));
    renderSettings("admin");

    const input = await ceilingInput();
    await user.clear(input);
    if (value) await user.type(input, value);
    await user.click(screen.getByRole("button", { name: "Save booking rules" }));

    expect(
      await screen.findByText("Extra guests must be a whole number from 0 to 1000."),
    ).toBeInTheDocument();
    expect(puts).toHaveLength(0);
  });

  it("shows a friendly message when the API answers 403", async () => {
    const user = userEvent.setup();
    mockApi(() => json({ code: "forbidden", message: "forbidden" }, 403));
    renderSettings("admin");

    await ceilingInput();
    await user.click(screen.getByRole("button", { name: "Save booking rules" }));

    expect(await screen.findByText("Only an admin can change this.")).toBeInTheDocument();
  });

  it("asks to retry later when the API answers 429", async () => {
    const user = userEvent.setup();
    mockApi(() => json({ code: "rate_limited", message: "slow down" }, 429));
    renderSettings("admin");

    await ceilingInput();
    await user.click(screen.getByRole("button", { name: "Save booking rules" }));

    expect(await screen.findByText(/Too many attempts/)).toBeInTheDocument();
  });

  it("does not show a raw unknown code", async () => {
    const user = userEvent.setup();
    mockApi(() => json({ code: "db_exploded", message: "x" }, 500));
    renderSettings("admin");

    await ceilingInput();
    await user.click(screen.getByRole("button", { name: "Save booking rules" }));

    expect(await screen.findByText(/^Couldn't save the settings\./)).toBeInTheDocument();
    expect(screen.queryByText("db_exploded")).not.toBeInTheDocument();
  });

  it("locks every field for a user who is not an admin, and says who can change them instead of offering Save", async () => {
    mockApi(() => json(CONFIG));
    renderSettings("write");

    expect(await ceilingInput()).toBeDisabled();
    expect(screen.getByLabelText("Offer a time every")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save booking rules" })).not.toBeInTheDocument();
    expect(screen.getByText("Only an admin can change this.")).toBeInTheDocument();
  });

  it("keeps what is being typed when another card saves a different part of the same settings", async () => {
    const user = userEvent.setup();
    mockApi(() => json(CONFIG));
    const { client } = renderSettings("admin");
    const input = await screen.findByLabelText("How long a table is held");
    await user.clear(input);
    await user.type(input, "105");
    // What the email card does after a save: the record comes back whole, with only its own fields changed.
    act(() => client.setQueryData(["config", "v1"], { ...CONFIG, notificationsEnabled: false }));
    expect(input).toHaveValue(105);
    // A change to the rules themselves, made elsewhere, does replace what is shown.
    act(() => client.setQueryData(["config", "v1"], { ...CONFIG, turnTimes: [{ upTo: 1000, minutes: 60 }] }));
    await waitFor(() => expect(input).toHaveValue(60));
  });

  it("allows changing the displayed reservation length without editing existing bookings", async () => {
    const user = userEvent.setup();
    const puts = mockApi(() => json(CONFIG));
    renderSettings("admin");
    const input = await screen.findByLabelText("How long a table is held");
    expect(input).toHaveValue(90);
    expect(screen.getByText(/Changes apply to new reservations/)).toBeInTheDocument();
    await user.clear(input);
    await user.type(input, "105");
    await user.click(screen.getByRole("button", { name: "Save booking rules" }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toMatchObject({ turnTimes: [{ upTo: 1000, minutes: 105 }] });
  });

});
