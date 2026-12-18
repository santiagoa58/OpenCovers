import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mockApi, renderWithApp, resetApiMocks, type MockResponse, type RecordedRequest } from "@/test/mock-api";
import { useUiStore } from "@/stores/ui-store";
import { useFloorDraftStore } from "./floor-draft";
import { FloorEditor } from "./floor-editor";

const TABLES = [
  { id: "t1", name: "T1", seats: 2, zone: "", shape: "square", posX: 80, posY: 80, rotation: 0 },
  { id: "t2", name: "T2", seats: 4, zone: "", shape: "round", posX: 240, posY: 80, rotation: 0 },
];
const BAR = { id: "i1", venueId: "v1", type: "bar", label: "Bar", posX: 80, posY: 320, width: 200, height: 44, rotation: 0 };
const NEW_PLANT = { id: "i2", venueId: "v1", type: "plant", label: "Plant", posX: 0, posY: 0, width: 28, height: 28, rotation: 0 };

type Handler = MockResponse | ((req: RecordedRequest) => MockResponse);

function setup(routes: Record<string, Handler> = {}) {
  return mockApi({
    "GET /v1/venues/v1/tables": { body: { tables: TABLES } },
    "GET /v1/venues/v1/floor-items": { body: { items: [BAR] } },
    "PATCH /v1/venues/v1/tables/t1": { body: { tables: TABLES } },
    "PATCH /v1/venues/v1/tables/t2": { body: { tables: TABLES } },
    "PATCH /v1/venues/v1/floor-items/i1": { body: { items: [BAR] } },
    "DELETE /v1/venues/v1/floor-items/i1": { body: { items: [] } },
    "POST /v1/venues/v1/floor-items": { body: { items: [BAR, NEW_PLANT] } },
    "PATCH /v1/venues/v1/floor-items/i2": { body: { items: [BAR, NEW_PLANT] } },
    ...routes,
  });
}

const node = (name: string) => screen.getByText(name).closest("[data-node]") as HTMLElement;
const piece = (name: string) => screen.getByRole("group", { name });
const sent = (api: ReturnType<typeof setup>) => api.writes().map((r) => [r.method, r.path.replace("/v1/venues/v1/", ""), r.body]);

/** A drag as the plan's own tests drive one: the page has no layout here, so the plan starts at the corner. */
function drag(el: HTMLElement, dx = 40, dy = 24) {
  fireEvent.pointerDown(el, { clientX: 100, clientY: 100 });
  fireEvent.pointerMove(el, { clientX: 100 + dx, clientY: 100 + dy });
  fireEvent.pointerUp(el);
}

async function arrange() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Arrange the floor" }));
  return user;
}

describe("FloorEditor", () => {
  beforeEach(() => useFloorDraftStore.setState({ sessions: {} }));
  afterEach(resetApiMocks);

  it("is a picture until arranging is asked for: a drag over a table moves nothing and sends nothing", async () => {
    const api = setup();
    renderWithApp(<FloorEditor venueId="v1" />);
    await screen.findByText("T1");
    expect(screen.getByText(/Tap a table to edit it\./)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add element" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Rotate/ })).not.toBeInTheDocument();
    expect(node("T1").className).not.toContain("touch-none");
    drag(node("T1"));
    expect(node("T1").style.left).toBe("80px");
    expect(screen.queryByTestId("floor-arrange-bar")).not.toBeInTheDocument();
    expect(api.writes()).toEqual([]);
  });

  it("opens the Edit table dialog for the table tapped, while the floor is only a picture", async () => {
    const api = setup();
    renderWithApp(<FloorEditor venueId="v1" />);
    await screen.findByText("T2");
    await userEvent.click(node("T2"));
    const dialog = await screen.findByRole("dialog", { name: "Edit table" });
    expect(within(dialog).getByLabelText("Name")).toHaveValue("T2");
    expect(api.writes()).toEqual([]);
  });

  it("does not open it for someone who may not arrange, who gets a plan to read", async () => {
    setup();
    renderWithApp(<FloorEditor venueId="v1" readOnly />);
    await screen.findByText("T2");
    await userEvent.click(node("T2"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Where each table stands in the room.")).toBeInTheDocument();
  });

  it("does not open it while arranging: a tap there only picks the table to move", async () => {
    setup();
    renderWithApp(<FloorEditor venueId="v1" />);
    const user = await arrange();
    await user.click(node("T2"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps every change in a draft while arranging: the bar counts them and nothing is sent", async () => {
    const api = setup();
    renderWithApp(<FloorEditor venueId="v1" />);
    const user = await arrange();
    expect(screen.getByRole("status")).toHaveTextContent("Nothing is saved until you tap Save floor plan.");
    expect(screen.getByRole("button", { name: "Add element" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Save floor plan" })).toBeDisabled();

    drag(node("T1"));
    expect(node("T1").style.left).toBe("120px");
    expect(screen.getByRole("status")).toHaveTextContent("1 change not saved");
    // The same table moved again is still one change.
    drag(node("T1"), 8, 0);
    expect(screen.getByRole("status")).toHaveTextContent("1 change not saved");

    await user.click(screen.getByRole("button", { name: "Rotate T1" }));
    fireEvent.focus(piece("T2, 4 seats"));
    await user.click(screen.getByRole("button", { name: "Rotate T2" }));
    fireEvent.focus(piece("Bar"));
    await user.click(screen.getByRole("button", { name: "Remove Bar" }));
    expect(screen.queryByRole("group", { name: "Bar" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("3 changes not saved");
    expect(api.writes()).toEqual([]);
  });

  it("does not count a table that was put back where it is saved", async () => {
    setup();
    renderWithApp(<FloorEditor venueId="v1" />);
    await arrange();
    drag(node("T1"), 40, 0);
    expect(screen.getByRole("status")).toHaveTextContent("1 change not saved");
    drag(node("T1"), -40, 0);
    expect(node("T1").style.left).toBe("80px");
    expect(screen.getByRole("status")).toHaveTextContent("Nothing is saved until you tap Save floor plan.");
  });

  it("adds a piece from the menu to the draft, picked out and clear of the tables", async () => {
    const api = setup();
    renderWithApp(<FloorEditor venueId="v1" />);
    const user = await arrange();
    await user.click(screen.getByRole("button", { name: "Add element" }));
    await user.click(await screen.findByRole("menuitem", { name: "Plant" }));
    const plant = await screen.findByRole("group", { name: "Plant" });
    expect(plant).toHaveAttribute("data-selected");
    expect(screen.getByRole("button", { name: "Remove Plant" })).toBeInTheDocument();
    const at = { x: parseFloat(plant.style.left), y: parseFloat(plant.style.top) };
    for (const taken of [...TABLES.map((t) => ({ x: t.posX, y: t.posY, w: 80, h: 80 })), { x: BAR.posX, y: BAR.posY, w: BAR.width, h: BAR.height }]) {
      const over = at.x < taken.x + taken.w && taken.x < at.x + 28 && at.y < taken.y + taken.h && taken.y < at.y + 28;
      expect(over, JSON.stringify({ at, taken })).toBe(false);
    }
    expect(screen.getByRole("status")).toHaveTextContent("1 change not saved");
    expect(api.writes()).toEqual([]);
  });

  it("undoes the last change, and a run of arrow-key steps as one", async () => {
    setup();
    renderWithApp(<FloorEditor venueId="v1" />);
    const user = await arrange();
    const undo = screen.getByRole("button", { name: "Undo the last change" });
    expect(undo).toBeDisabled();
    drag(node("T1"));
    drag(node("T2"));
    expect(screen.getByRole("status")).toHaveTextContent("2 changes not saved");
    await user.click(undo);
    expect(node("T2").style.left).toBe("240px");
    expect(node("T1").style.left).toBe("120px");

    for (let i = 0; i < 3; i++) fireEvent.keyDown(piece("T2, 4 seats"), { key: "ArrowRight" });
    expect(node("T2").style.left).toBe("264px");
    await user.click(undo);
    expect(node("T2").style.left).toBe("240px");
    await user.click(undo);
    expect(node("T1").style.left).toBe("80px");
    expect(undo).toBeDisabled();
  });

  it("asks once before Cancel discards changes, then shows the saved plan again and has sent nothing", async () => {
    const api = setup();
    renderWithApp(<FloorEditor venueId="v1" />);
    const user = await arrange();
    drag(node("T1"));
    drag(node("T2"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    const dialog = await screen.findByRole("dialog", { name: "Discard 2 changes?" });
    await user.click(within(dialog).getByRole("button", { name: "Keep arranging" }));
    expect(node("T1").style.left).toBe("120px");

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Discard changes" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Arrange the floor" })).toBeInTheDocument());
    expect(node("T1").style.left).toBe("80px");
    expect(node("T2").style.left).toBe("240px");
    expect(screen.queryByTestId("floor-arrange-bar")).not.toBeInTheDocument();
    expect(api.writes()).toEqual([]);
  });

  it("leaves arranging without a question when nothing was changed", async () => {
    setup();
    renderWithApp(<FloorEditor venueId="v1" />);
    const user = await arrange();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Arrange the floor" })).toHaveFocus();
  });

  it("sends exactly what changed on Save floor plan, in order, then says so once and leaves arranging", async () => {
    // The bar is removed before the plant is made, so the engine's answer to the new plant holds the plant alone.
    const api = setup({
      "POST /v1/venues/v1/floor-items": { body: { items: [NEW_PLANT] } },
      "PATCH /v1/venues/v1/floor-items/i2": { body: { items: [NEW_PLANT] } },
    });
    renderWithApp(<FloorEditor venueId="v1" />);
    const user = await arrange();
    drag(node("T1"));
    fireEvent.focus(piece("T2, 4 seats"));
    await user.click(screen.getByRole("button", { name: "Rotate T2" }));
    fireEvent.focus(piece("Bar"));
    await user.click(screen.getByRole("button", { name: "Remove Bar" }));
    await user.click(screen.getByRole("button", { name: "Add element" }));
    await user.click(await screen.findByRole("menuitem", { name: "Plant" }));
    const plant = await screen.findByRole("group", { name: "Plant" });
    const at = { x: parseFloat(plant.style.left), y: parseFloat(plant.style.top) };
    expect(screen.getByRole("status")).toHaveTextContent("4 changes not saved");
    expect(api.writes()).toEqual([]);

    await user.click(screen.getByRole("button", { name: "Save floor plan" }));
    expect(await screen.findByText("Floor plan saved")).toBeInTheDocument();
    expect(sent(api)).toEqual([
      ["PATCH", "tables/t1", { x: 120, y: 104 }],
      ["PATCH", "tables/t2", { rotation: 90 }],
      ["DELETE", "floor-items/i1", undefined],
      ["POST", "floor-items", { type: "plant", label: "Plant", width: 28, height: 28 }],
      ["PATCH", "floor-items/i2", { x: at.x, y: at.y, rotation: 0 }],
    ]);
    expect(screen.getByRole("button", { name: "Arrange the floor" })).toBeInTheDocument();
    expect(screen.queryByTestId("floor-arrange-bar")).not.toBeInTheDocument();
    expect(screen.getAllByText("Floor plan saved")).toHaveLength(1);
  });

  it("keeps what a failed save did not save, says what was and was not saved, and retries only the rest", async () => {
    let t2Fails = true;
    const api = setup({
      "PATCH /v1/venues/v1/tables/t2": () => (t2Fails ? { status: 500, body: { code: "internal" } } : { body: { tables: TABLES } }),
    });
    renderWithApp(<FloorEditor venueId="v1" />);
    const user = await arrange();
    drag(node("T1"));
    drag(node("T2"));
    fireEvent.focus(piece("Bar"));
    await user.click(screen.getByRole("button", { name: "Rotate Bar" }));
    await user.click(screen.getByRole("button", { name: "Save floor plan" }));

    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByRole("status")).toHaveTextContent("1 change was saved. 2 changes are still not saved. Couldn't save the floor plan.");
    expect(sent(api)).toEqual([
      ["PATCH", "tables/t1", { x: 120, y: 104 }],
      ["PATCH", "tables/t2", { x: 280, y: 104 }],
    ]);
    // Still arranging, with the two unsaved changes on the plan.
    expect(node("T2").style.left).toBe("280px");
    expect(screen.getByRole("button", { name: "Add element" })).toBeInTheDocument();

    t2Fails = false;
    await user.click(retry);
    expect(await screen.findByText("Floor plan saved")).toBeInTheDocument();
    expect(sent(api).slice(2)).toEqual([
      ["PATCH", "tables/t2", { x: 280, y: 104 }],
      ["PATCH", "floor-items/i1", { rotation: 90 }],
    ]);
  });

  it("does not make a second copy of a new piece when placing it failed and the save is retried", async () => {
    let placeFails = true;
    let made = false;
    const api = setup({
      "GET /v1/venues/v1/floor-items": () => ({ body: { items: made ? [BAR, NEW_PLANT] : [BAR] } }),
      "POST /v1/venues/v1/floor-items": () => {
        made = true;
        return { body: { items: [BAR, NEW_PLANT] } };
      },
      "PATCH /v1/venues/v1/floor-items/i2": () => (placeFails ? { status: 500, body: { code: "internal" } } : { body: { items: [BAR, NEW_PLANT] } }),
    });
    renderWithApp(<FloorEditor venueId="v1" />);
    const user = await arrange();
    await user.click(screen.getByRole("button", { name: "Add element" }));
    await user.click(await screen.findByRole("menuitem", { name: "Plant" }));
    await screen.findByRole("group", { name: "Plant" });
    await user.click(screen.getByRole("button", { name: "Save floor plan" }));
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByRole("status")).toHaveTextContent("Nothing was saved. 1 change is still not saved.");
    // The plant exists by now, so it stays on the plan where it was put, as a piece that has still to be placed.
    expect(screen.getByRole("group", { name: "Plant" })).toBeInTheDocument();
    placeFails = false;
    await user.click(retry);
    expect(await screen.findByText("Floor plan saved")).toBeInTheDocument();
    expect(api.calls("POST", "/v1/venues/v1/floor-items")).toHaveLength(1);
    expect(api.calls("PATCH", "/v1/venues/v1/floor-items/i2")).toHaveLength(2);
  });

  it("still has the unsaved layout when the editor comes back after another Settings tab was opened", async () => {
    const api = setup();
    const first = renderWithApp(<FloorEditor venueId="v1" />);
    await arrange();
    drag(node("T1"));
    first.unmount();

    renderWithApp(<FloorEditor venueId="v1" />);
    await screen.findByText("T1");
    expect(node("T1").style.left).toBe("120px");
    expect(screen.getByRole("status")).toHaveTextContent("1 change not saved");
    expect(await screen.findByText("The floor plan has 1 change not saved")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save floor plan" })).toBeEnabled();
    expect(api.writes()).toEqual([]);
  });

  it("forgets arranging that changed nothing when the editor leaves the page", async () => {
    setup();
    const first = renderWithApp(<FloorEditor venueId="v1" />);
    await arrange();
    first.unmount();
    renderWithApp(<FloorEditor venueId="v1" />);
    expect(await screen.findByRole("button", { name: "Arrange the floor" })).toBeInTheDocument();
  });

  it("asks before the page is closed or reloaded while a layout is not saved, and only then", async () => {
    setup();
    renderWithApp(<FloorEditor venueId="v1" />);
    const leaving = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const user = await arrange();
    expect(leaving()).toBe(false);
    drag(node("T1"));
    expect(leaving()).toBe(true);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Discard changes" }));
    expect(leaving()).toBe(false);
  });

  it("speaks Spanish", async () => {
    useUiStore.setState({ locale: "es" });
    setup();
    renderWithApp(<FloorEditor venueId="v1" />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Organizar la sala" }));
    drag(node("T1"));
    drag(node("T2"));
    expect(screen.getByRole("status")).toHaveTextContent("2 cambios sin guardar");
    expect(screen.getByRole("button", { name: "Guardar plano" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Añadir elemento" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(await screen.findByRole("dialog", { name: "¿Descartar 2 cambios?" })).toBeInTheDocument();
  });
});
