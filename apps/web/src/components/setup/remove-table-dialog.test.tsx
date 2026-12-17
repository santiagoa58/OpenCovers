import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { useUiStore } from "@/stores/ui-store";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { SetupView } from "./setup-view";

const TABLES = {
  tables: [
    { id: "t1", name: "Mesa 1", seats: 4, zone: "Terraza", shape: "round", posX: 3, posY: 2, rotation: 90 },
    { id: "t2", name: "Mesa 2", seats: 2, zone: "", shape: "square", posX: 0, posY: 0, rotation: 0 },
  ],
};
const SERVICES = { services: [{ name: "dinner", openStart: "20:00", openEnd: "23:00", days: [1, 2, 3, 4, 5, 6, 7] }] };

/** What the API answers while reservations still hold the table (C81). */
const inUse = (reservations: number, nextDate: string) => ({
  status: 409,
  body: { code: "table_in_use", message: "ignored by the app", retryable: false, details: { reservations, nextDate } },
});

function setup(remove: Parameters<typeof mockApi>[0][string]) {
  window.history.replaceState(null, "", "/?section=room");
  return mockApi({
    "GET /v1/venues/v1/tables": { body: TABLES },
    "GET /v1/venues/v1/services": { body: SERVICES },
    "DELETE /v1/venues/v1/tables/t1": remove,
    "POST /v1/venues/v1/tables": { body: TABLES },
    "PATCH /v1/venues/v1/tables/t1": { body: TABLES },
  });
}

afterEach(() => {
  useUiStore.setState({ locale: "en" });
  window.history.replaceState(null, "", "/");
  resetApiMocks();
});

describe("removing a table that still has reservations", () => {
  it("says so inside the dialog, with how many and from when, and what to do", async () => {
    const user = userEvent.setup();
    const api = setup(inUse(3, "2026-12-19"));
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await user.click(await screen.findByRole("button", { name: "More for Mesa 1" }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await user.click(await screen.findByRole("button", { name: "Remove table" }));

    const dialog = await screen.findByRole("dialog");
    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent(
      "This table has 3 reservations, the next on Saturday, December 19. Move them to another table first.",
    );
    // The dialog is still the one about this table, and nothing was removed behind it.
    expect(within(dialog).getByRole("heading", { name: "Remove Mesa 1?" })).toBeInTheDocument();
    expect(dialog).toHaveAccessibleDescription(/This table has 3 reservations/);
    expect(api.calls("DELETE", "/v1/venues/v1/tables/t1")).toHaveLength(1);
    expect(screen.queryByText("Mesa 1 removed")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();

    // Asking again would get the same answer, so the only choice left keeps the table.
    expect(within(dialog).queryByRole("button", { name: "Remove table" })).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/You can undo this right after/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Keep table" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "More for Mesa 1" })).toBeInTheDocument();
  });

  it("words one reservation in the singular", async () => {
    const user = userEvent.setup();
    setup(inUse(1, "2026-12-16"));
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await user.click(await screen.findByRole("button", { name: "More for Mesa 1" }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await user.click(await screen.findByRole("button", { name: "Remove table" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This table has 1 reservation, on Wednesday, December 16. Move it to another table first.",
    );
  });

  it("says it in Spanish", async () => {
    useUiStore.setState({ locale: "es" });
    const user = userEvent.setup();
    setup(inUse(3, "2026-12-19"));
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await user.click(await screen.findByRole("button", { name: "Más opciones de Mesa 1" }));
    await user.click(await screen.findByRole("menuitem", { name: "Quitar" }));
    await user.click(await screen.findByRole("button", { name: "Quitar mesa" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Esta mesa tiene 3 reservas, la próxima el sábado, 19 de diciembre. Cámbialas antes a otra mesa.",
    );
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Conservar mesa" })).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).queryByRole("button", { name: "Quitar mesa" })).not.toBeInTheDocument();
  });

  it("starts clean the next time: another table, or the same one once its reservations have moved", async () => {
    const user = userEvent.setup();
    let held = true;
    const api = setup(() => (held ? inUse(2, "2026-12-19") : { body: { tables: [TABLES.tables[1]] } }));
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await user.click(await screen.findByRole("button", { name: "More for Mesa 1" }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await user.click(await screen.findByRole("button", { name: "Remove table" }));
    await user.click(await screen.findByRole("button", { name: "Keep table" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Another table's dialog carries nothing of the refusal.
    await user.click(screen.getByRole("button", { name: "More for Mesa 2" }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    const other = await screen.findByRole("dialog");
    expect(within(other).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(other).getByText(/You can undo this right after/)).toBeInTheDocument();
    await user.click(within(other).getByRole("button", { name: "Keep table" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Staff moved the reservations: the same table now goes, and Undo puts it back as it was.
    held = false;
    await user.click(screen.getByRole("button", { name: "More for Mesa 1" }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    expect(within(await screen.findByRole("dialog")).queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove table" }));
    expect(await screen.findByText("Mesa 1 removed")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Mesa 1 added back")).toBeInTheDocument();
    expect(api.calls("POST", "/v1/venues/v1/tables")[0].body).toEqual({ id: "t1", name: "Mesa 1", seats: 4, zone: "Terraza", shape: "round" });
    expect(api.calls("PATCH", "/v1/venues/v1/tables/t1")[0].body).toEqual({ x: 3, y: 2, rotation: 90 });
  });

  it("still says it when the answer carries no count, as an older API would", async () => {
    const user = userEvent.setup();
    setup({ status: 409, body: { code: "table_in_use", message: "table_in_use", retryable: false } });
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await user.click(await screen.findByRole("button", { name: "More for Mesa 1" }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await user.click(await screen.findByRole("button", { name: "Remove table" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This table still has reservations. Move them to another table first.");
  });

  it("keeps any other failure as a notice and closes the dialog, as before", async () => {
    const user = userEvent.setup();
    setup({ status: 500, body: { code: "something_new", message: "something_new", retryable: false } });
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await user.click(await screen.findByRole("button", { name: "More for Mesa 1" }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    await user.click(await screen.findByRole("button", { name: "Remove table" }));
    expect(await screen.findByText(/Couldn't remove it\./)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
