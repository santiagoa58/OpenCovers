import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { freeTableCell } from "@/components/floor/geometry";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { TableFormDialog } from "./table-form-dialog";
import { tableIdFrom } from "./table-id";

const table = (id: string, posX: number, posY: number) => ({ id, name: id, seats: 2, zone: "main", shape: "round", posX, posY, rotation: 0 });

describe("freeTableCell", () => {
  it("starts at the first cell of an empty plan and never gives a place a table already has", () => {
    expect(freeTableCell([])).toEqual({ x: 24, y: 24 });
    expect(freeTableCell([table("a", 24, 24)])).toEqual({ x: 120, y: 24 });
    // Tables the engine made before this, all in the corner, are one taken place.
    expect(freeTableCell([table("a", 0, 0), table("b", 0, 0)])).toEqual({ x: 120, y: 24 });
  });

  it("goes on to the next row when a row is full", () => {
    const row = [24, 120, 216, 312, 408].map((x, index) => table(`t${index}`, x, 24));
    expect(freeTableCell(row)).toEqual({ x: 24, y: 120 });
  });
});

describe("tableIdFrom", () => {
  it("makes an id from the name and keeps it apart from the ones in use", () => {
    expect(tableIdFrom("Window 2", [])).toBe("window-2");
    expect(tableIdFrom("Terraza Añil", [])).toBe("terraza-anil");
    expect(tableIdFrom("Window 2", ["window-2"])).toBe("window-2-2");
    expect(tableIdFrom("  ", [])).toBe("table");
  });
});

describe("TableFormDialog", () => {
  afterEach(resetApiMocks);

  it("adds a table from its name alone: the id follows the name and the table gets a free place on the plan", async () => {
    const existing = [table("t1", 24, 24)];
    const api = mockApi({
      "GET /v1/venues/v1/tables": { body: { tables: existing } },
      "POST /v1/venues/v1/tables": { body: { tables: [...existing, table("window", 0, 0)] } },
      "PATCH /v1/venues/v1/tables/window": { body: { tables: [] } },
    });
    renderWithApp(<TableFormDialog venueId="v1" open onOpenChange={() => {}} />);
    const user = userEvent.setup();

    await waitFor(() => expect(api.calls("GET", "/v1/venues/v1/tables")).toHaveLength(1));
    await user.type(screen.getByLabelText("Name"), "Window");
    expect(screen.getByLabelText("Table code")).toHaveValue("window");
    await user.click(screen.getByRole("button", { name: "Add table" }));

    await waitFor(() => expect(api.calls("PATCH", "/v1/venues/v1/tables/window")).toHaveLength(1));
    expect(api.calls("POST", "/v1/venues/v1/tables")[0].body).toMatchObject({ id: "window", name: "Window", seats: 2 });
    expect(api.calls("PATCH", "/v1/venues/v1/tables/window")[0].body).toEqual({ x: 120, y: 24, rotation: 0 });
  });

  it("keeps an id the person wrote themselves", async () => {
    const api = mockApi({
      "GET /v1/venues/v1/tables": { body: { tables: [] } },
      "POST /v1/venues/v1/tables": { body: { tables: [] } },
      "PATCH /v1/venues/v1/tables/b7": { body: { tables: [] } },
    });
    renderWithApp(<TableFormDialog venueId="v1" open onOpenChange={() => {}} />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Table code"), "b7");
    await user.type(screen.getByLabelText("Name"), "Bar 7");
    expect(screen.getByLabelText("Table code")).toHaveValue("b7");
    await user.click(screen.getByRole("button", { name: "Add table" }));
    await waitFor(() => expect(api.calls("POST", "/v1/venues/v1/tables")).toHaveLength(1));
    expect(api.calls("POST", "/v1/venues/v1/tables")[0].body).toMatchObject({ id: "b7", name: "Bar 7" });
  });

  it("does not move a table that is being edited", async () => {
    const api = mockApi({ "POST /v1/venues/v1/tables": { body: { tables: [] } } });
    renderWithApp(<TableFormDialog venueId="v1" open onOpenChange={() => {}} initial={table("t1", 200, 80)} />);
    const user = userEvent.setup();

    expect(screen.getByLabelText("Table code")).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(api.calls("POST", "/v1/venues/v1/tables")).toHaveLength(1));
    expect(api.writes()).toHaveLength(1);
  });

  it("does not give a table the name of an extra one, which the list of tables does not show", async () => {
    const api = mockApi({ "GET /v1/venues/v1/tables": { body: { tables: [{ ...table("x1", 0, 0), name: "Long", layoutOnly: true }] } } });
    renderWithApp(<TableFormDialog venueId="v1" open onOpenChange={() => {}} />);
    const user = userEvent.setup();
    await waitFor(() => expect(api.calls("GET", "/v1/venues/v1/tables")).toHaveLength(1));
    await user.type(screen.getByLabelText("Name"), "long");
    await user.click(screen.getByRole("button", { name: "Add table" }));
    expect(await screen.findByText("Another table has this name.")).toBeInTheDocument();
    expect(api.writes()).toHaveLength(0);
  });

  it("adds a run of numbered tables from one name, each on the next free place, with one Add button", async () => {
    const api = mockApi({
      "GET /v1/venues/v1/tables": { body: { tables: [] } },
      "POST /v1/venues/v1/tables": { body: { tables: [] } },
      "PATCH /v1/venues/v1/tables/a1": { body: { tables: [] } },
      "PATCH /v1/venues/v1/tables/a2": { body: { tables: [] } },
      "PATCH /v1/venues/v1/tables/a3": { body: { tables: [] } },
    });
    renderWithApp(<TableFormDialog venueId="v1" open onOpenChange={() => {}} />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Name"), "A1");
    await user.clear(screen.getByLabelText("How many"));
    await user.type(screen.getByLabelText("How many"), "3");
    expect(screen.getByText("Adds A1–A3")).toBeInTheDocument();
    expect(screen.queryByLabelText("Table code")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add 3 tables" }));

    await waitFor(() => expect(api.calls("PATCH", "/v1/venues/v1/tables/a3")).toHaveLength(1));
    expect(api.calls("POST", "/v1/venues/v1/tables").map((call) => call.body)).toEqual([
      expect.objectContaining({ id: "a1", name: "A1", seats: 2 }),
      expect.objectContaining({ id: "a2", name: "A2", seats: 2 }),
      expect.objectContaining({ id: "a3", name: "A3", seats: 2 }),
    ]);
  });

  it("keeps the tables that were saved and offers the rest again when one fails", async () => {
    let posted = 0;
    mockApi({
      "GET /v1/venues/v1/tables": { body: { tables: [] } },
      "POST /v1/venues/v1/tables": () => (++posted === 2 ? { status: 500, body: { code: "transient" } } : { body: { tables: [] } }),
      "PATCH /v1/venues/v1/tables/a1": { body: { tables: [] } },
    });
    renderWithApp(<TableFormDialog venueId="v1" open onOpenChange={() => {}} />);
    const user = userEvent.setup();

    await user.type(screen.getByLabelText("Name"), "A1");
    await user.clear(screen.getByLabelText("How many"));
    await user.type(screen.getByLabelText("How many"), "3");
    await user.click(screen.getByRole("button", { name: "Add 3 tables" }));

    expect(await screen.findByText(/1 table was added first/)).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toHaveValue("A2");
    expect(screen.getByRole("button", { name: "Add 2 tables" })).toBeInTheDocument();
  });
});
