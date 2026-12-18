import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { TablesSection } from "./tables-section";

const table = (id: string, name: string, seats: number) => ({ id, name, seats, zone: "", shape: "round", posX: 0, posY: 0, rotation: 0 });
const TABLES = [table("a", "Corner booth for the regulars", 6), table("b", "P7", 2)];

function setup() {
  mockApi({ "GET /v1/venues/v1/tables": { body: { tables: TABLES } } });
}

describe("TablesSection", () => {
  afterEach(resetApiMocks);

  it("shows every name in full, never cut to an ellipsis, with the seats under it", async () => {
    setup();
    renderWithApp(<TablesSection venueId="v1" canEdit />);
    const long = await screen.findByText("Corner booth for the regulars");
    expect(long.className).not.toContain("truncate");
    expect(long.closest("li")?.querySelector(".truncate")).toBeNull();
    expect(within(long.closest("li") as HTMLElement).getByText("6 seats")).toBeInTheDocument();
  });

  it("shows the names in full to someone who cannot edit, with nothing to open", async () => {
    setup();
    renderWithApp(<TablesSection venueId="v1" canEdit={false} />);
    const name = await screen.findByText("Corner booth for the regulars");
    expect(name.className).not.toContain("truncate");
    expect(screen.queryByRole("button", { name: /^Edit / })).not.toBeInTheDocument();
  });

  it("opens the table to edit when its tile is tapped", async () => {
    setup();
    renderWithApp(<TablesSection venueId="v1" canEdit />);
    await userEvent.click(await screen.findByRole("button", { name: "Edit P7" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit table" });
    expect(within(dialog).getByLabelText("Name")).toHaveValue("P7");
  });

  it("keeps the menu for Edit and Remove on each tile", async () => {
    setup();
    renderWithApp(<TablesSection venueId="v1" canEdit />);
    await userEvent.click(await screen.findByRole("button", { name: "More for P7" }));
    expect(await screen.findByRole("menuitem", { name: "Edit" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Remove" })).toBeInTheDocument();
  });
});
