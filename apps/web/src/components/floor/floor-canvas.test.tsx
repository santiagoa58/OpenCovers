import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithApp } from "@/test/mock-api";
import { FloorCanvas } from "./floor-canvas";

const table = (shape: string, seats = 6) => ({ id: "t1", name: "T1", seats, shape, posX: 0, posY: 0 });

function face() {
  return screen.getByText("T1").closest(".border-2") as HTMLElement;
}

describe("table shapes", () => {
  it("draws an oval table wider than tall, with an elliptical outline", () => {
    renderWithApp(<FloorCanvas tables={[table("oval")]} mode="view" />);
    const el = face();
    expect(parseFloat(el.style.width)).toBeGreaterThan(parseFloat(el.style.height));
    expect(el.className).toContain("rounded-[50%]");
  });

  it("grows an oval table with its seats, up to a limit", () => {
    const { unmount } = renderWithApp(<FloorCanvas tables={[table("oval", 2)]} mode="view" />);
    const small = parseFloat(face().style.width);
    unmount();
    renderWithApp(<FloorCanvas tables={[table("oval", 20)]} mode="view" />);
    const large = parseFloat(face().style.width);
    expect(large).toBeGreaterThan(small);
    expect(large).toBeLessThanOrEqual(96);
  });

  it("keeps round tables round", () => {
    renderWithApp(<FloorCanvas tables={[table("round", 4)]} mode="view" />);
    const el = face();
    expect(el.style.width).toBe(el.style.height);
    expect(el.className).toContain("rounded-full");
  });

  it("draws a long table that stretches with its seats up to a limit", () => {
    const { unmount } = renderWithApp(<FloorCanvas tables={[table("long", 4)]} mode="view" />);
    const short = face();
    const shortW = parseFloat(short.style.width);
    expect(shortW).toBeGreaterThan(parseFloat(short.style.height) * 2);
    expect(short.className).toContain("rounded-lg");
    unmount();
    renderWithApp(<FloorCanvas tables={[table("long", 30)]} mode="view" />);
    const longW = parseFloat(face().style.width);
    expect(longW).toBeGreaterThan(shortW);
    expect(longW).toBeLessThanOrEqual(220);
  });

  it("keeps the name of a long table inside it when it is turned on its side", () => {
    renderWithApp(<FloorCanvas tables={[{ ...table("long", 6), name: "Mesa larga del fondo", rotation: 90 }]} mode="view" />);
    const name = screen.getByText("Mesa larga del fondo");
    expect(name.className).toContain("truncate");
    expect(parseFloat(name.style.maxWidth)).toBe(36 - 6);
  });

  it("lets the name of a long table use its whole length when it lies flat, in either direction", () => {
    for (const rotation of [0, 180, 20, 360]) {
      const { unmount } = renderWithApp(
        <FloorCanvas tables={[{ ...table("long", 6), name: "Mesa larga", rotation }]} mode="view" />,
      );
      expect(parseFloat(screen.getByText("Mesa larga").style.maxWidth), String(rotation)).toBeGreaterThan(36);
      unmount();
    }
  });

  it("gives a name on a diagonal long table the chord across it, between its depth and its length", () => {
    renderWithApp(<FloorCanvas tables={[{ ...table("long", 6), name: "Barra", rotation: 45 }]} mode="view" />);
    const room = parseFloat(screen.getByText("Barra").style.maxWidth);
    expect(room).toBeGreaterThan(36 - 6);
    expect(room).toBeLessThan(110 - 6);
    expect(room).toBeCloseTo(36 / Math.sin(Math.PI / 4) - 6, 2);
  });

  it("lets the name of a free table take two lines at most, inside the table, and keeps it whole in a tooltip", () => {
    renderWithApp(<FloorCanvas tables={[{ ...table("square", 2), name: "Terraza 1" }]} mode="view" />);
    const name = screen.getByText("Terraza 1");
    expect(name.className).toContain("line-clamp-2");
    expect(name).toHaveAttribute("title", "Terraza 1");
    expect(parseFloat(name.style.maxWidth)).toBe(52 - 6);
  });

  it("writes a longer name smaller, so a name like Terraza 1 stays on one line", () => {
    renderWithApp(
      <FloorCanvas
        tables={[
          { ...table("square", 2), id: "a", name: "Mesa 1" },
          { ...table("square", 2), id: "b", name: "Terraza 1" },
        ]}
        mode="view"
      />,
    );
    expect(screen.getByText("Mesa 1").className).toContain("text-[11px]");
    expect(screen.getByText("Terraza 1").className).toContain("text-[10px]");
  });

  it("shows the party on an occupied table with the people icon, and who holds it in the tag under it", () => {
    renderWithApp(
      <FloorCanvas
        tables={[{ ...table("round", 4), name: "Reservado VIP", occupied: true, guestName: "Dan", partySize: 3 }]}
        mode="view"
      />,
    );
    const name = screen.getByText("Reservado VIP");
    expect(parseFloat(name.style.maxWidth)).toBeLessThan(58);
    // The number of people never stands alone beside the name: it follows the people icon.
    const people = name.nextElementSibling as HTMLElement;
    expect(people).toHaveTextContent("3");
    expect(people.querySelector("svg")).not.toBeNull();
    const tag = screen.getByTestId("floor-name-tag");
    expect(tag).toHaveTextContent("Dan");
    expect(screen.getByText("Dan").className).toContain("truncate");
  });

  it("shows no placeholder line on an occupied table without a guest name", () => {
    renderWithApp(<FloorCanvas tables={[{ ...table("square", 2), occupied: true, partySize: 2 }]} mode="view" />);
    expect(screen.getByTestId("floor-name-tag")).toHaveTextContent("booked");
    expect(screen.queryByText("—")).not.toBeInTheDocument();
  });

  it("draws a table saved as rect as a rectangle", () => {
    renderWithApp(<FloorCanvas tables={[table("rect")]} mode="view" />);
    const el = face();
    expect(el.style.width).toBe("64px");
    expect(el.style.height).toBe("46px");
  });
});

describe("a plan wider than the screen", () => {
  const wide = [
    { id: "a", name: "A", seats: 2, shape: "square", posX: 0, posY: 0 },
    { id: "b", name: "B", seats: 2, shape: "square", posX: 896, posY: 0 },
  ];
  // The plan is 896 + 80 + 24 = 1000 px wide.
  function frameOf(width: number) {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly cb: () => void) {}
        observe() {
          this.cb();
        }
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(width);
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("grows to fill a wider screen while it is only looked at, so names are easier to read", () => {
    frameOf(1200);
    renderWithApp(<FloorCanvas tables={wide} mode="view" />);
    expect(screen.getByTestId("floor-canvas").style.transform).toBe("scale(1.2)");
    expect(screen.queryByRole("button", { name: "Full size" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Fit to screen" })).not.toBeInTheDocument();
  });

  it("never grows past a readable limit, and fills the rest of the frame with floor", () => {
    frameOf(2400);
    renderWithApp(<FloorCanvas tables={wide} mode="view" />);
    expect(screen.getByTestId("floor-canvas").style.transform).toBe("scale(1.6)");
    expect(screen.getByTestId("floor-canvas").style.width).toBe("1500px");
  });

  it("is left at its real size when it fits and is being arranged", () => {
    frameOf(1200);
    renderWithApp(<FloorCanvas tables={wide} mode="edit" />);
    expect(screen.getByTestId("floor-canvas").style.transform).toBe("");
    expect(screen.queryByRole("button", { name: "Full size" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Fit to screen" })).not.toBeInTheDocument();
  });

  it("is shrunk to fit a tablet, and can be put back at its real size", async () => {
    frameOf(800);
    const user = userEvent.setup();
    renderWithApp(<FloorCanvas tables={wide} mode="view" />);
    expect(screen.getByTestId("floor-canvas").style.transform).toBe("scale(0.8)");
    expect(screen.getByText("Whole plan at 80%")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Full size" }));
    expect(screen.getByTestId("floor-canvas").style.transform).toBe("");
    expect(screen.getByTestId("floor-canvas").style.minWidth).toBe("1000px");
    expect(screen.getByText("Scroll sideways for the rest")).toBeInTheDocument();
  });

  it("opens at its real size on a phone, where shrinking would make it unreadable, and can show the whole plan", async () => {
    frameOf(350);
    const user = userEvent.setup();
    renderWithApp(<FloorCanvas tables={wide} mode="view" />);
    expect(screen.getByTestId("floor-canvas").style.transform).toBe("");
    await user.click(screen.getByRole("button", { name: "Fit to screen" }));
    expect(screen.getByTestId("floor-canvas").style.transform).toBe("scale(0.35)");
  });

  it("moves a table by the distance on the plan, not on the screen, while it is shrunk", () => {
    frameOf(500);
    Element.prototype.setPointerCapture = vi.fn();
    const onTableUpdate = vi.fn();
    renderWithApp(<FloorCanvas tables={wide} mode="edit" onTableUpdate={onTableUpdate} />);
    fireEvent.click(screen.getByRole("button", { name: "Fit to screen" }));
    expect(screen.getByTestId("floor-canvas").style.transform).toBe("scale(0.5)");
    const node = screen.getByText("A").closest(".cursor-move") as HTMLElement;
    fireEvent.pointerDown(node, { clientX: 10, clientY: 10 });
    fireEvent.pointerMove(node, { clientX: 50, clientY: 30 });
    fireEvent.pointerUp(node);
    expect(onTableUpdate).toHaveBeenCalledWith("a", { x: 80, y: 40 });
  });
});

describe("editing room elements", () => {
  const item = { id: "i1", type: "bar", label: "Bar", posX: 40, posY: 40, width: 160, height: 48 };

  it("resizes an element from its corner without moving it", () => {
    Element.prototype.setPointerCapture = vi.fn();
    const onItemUpdate = vi.fn();
    renderWithApp(<FloorCanvas tables={[]} items={[item]} mode="edit" onItemUpdate={onItemUpdate} />);
    // The handles belong to the piece that is picked out.
    fireEvent.focus(screen.getByRole("group", { name: "Bar" }));
    const handle = screen.getByTitle("Resize");
    fireEvent.pointerDown(handle, { clientX: 200, clientY: 88 });
    fireEvent.pointerMove(handle, { clientX: 240, clientY: 104 });
    fireEvent.pointerUp(handle);
    expect(onItemUpdate).toHaveBeenCalledTimes(1);
    expect(onItemUpdate).toHaveBeenCalledWith("i1", { width: 200, height: 64 });
  });
});

describe("the plan of the editor", () => {
  const tables = [
    { id: "a", name: "A", seats: 2, shape: "square", posX: 80, posY: 80 },
    { id: "b", name: "B", seats: 4, shape: "round", posX: 240, posY: 80 },
  ];
  const item = { id: "i1", type: "plant", label: "Plant", posX: 400, posY: 80, width: 28, height: 28 };
  const node = (name: string) => screen.getByText(name).closest("[data-node]") as HTMLElement;

  function drag(el: HTMLElement, end: "pointerUp" | "pointerCancel" | "none" = "pointerUp") {
    fireEvent.pointerDown(el, { clientX: 100, clientY: 100 });
    fireEvent.pointerMove(el, { clientX: 140, clientY: 124 });
    if (end !== "none") fireEvent[end](el);
  }

  it("is only a picture while it is locked: nothing takes a drag, the touch or the focus, and there are no handles", () => {
    const onTableUpdate = vi.fn();
    const onItemUpdate = vi.fn();
    renderWithApp(
      <FloorCanvas tables={tables} items={[item]} mode="edit" locked onTableUpdate={onTableUpdate} onItemUpdate={onItemUpdate} />,
    );
    for (const el of [node("A"), screen.getByRole("img", { name: "Plant" }).parentElement as HTMLElement]) {
      expect(el.className).not.toContain("touch-none");
      expect(el.className).not.toContain("cursor-move");
      expect(el).not.toHaveAttribute("tabindex");
      drag(el);
      fireEvent.keyDown(el, { key: "ArrowRight" });
    }
    expect(onTableUpdate).not.toHaveBeenCalled();
    expect(onItemUpdate).not.toHaveBeenCalled();
    expect(node("A").style.left).toBe("80px");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Resize")).not.toBeInTheDocument();
  });

  it("draws the locked plan exactly where the arranged one is, not cropped or enlarged as the live floor", () => {
    const { unmount } = renderWithApp(<FloorCanvas tables={tables} mode="edit" locked />);
    const locked = { left: node("A").style.left, top: node("A").style.top, height: screen.getByTestId("floor-canvas").style.height };
    unmount();
    renderWithApp(<FloorCanvas tables={tables} mode="edit" />);
    expect({ left: node("A").style.left, top: node("A").style.top, height: screen.getByTestId("floor-canvas").style.height }).toEqual(locked);
    expect(locked.left).toBe("80px");
  });

  it("shows the handles of the one table or piece that is picked out", () => {
    renderWithApp(<FloorCanvas tables={tables} items={[item]} mode="edit" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    fireEvent.pointerDown(node("A"), { clientX: 100, clientY: 100 });
    fireEvent.pointerUp(node("A"));
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Rotate A"]);
    fireEvent.focus(screen.getByRole("group", { name: "Plant" }));
    expect(screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Rotate Plant", "Remove Plant"]);
  });

  it("lifts a table while it is held and reports where it was dropped, on the grid", () => {
    const onTableUpdate = vi.fn();
    renderWithApp(<FloorCanvas tables={tables} mode="edit" onTableUpdate={onTableUpdate} />);
    drag(node("A"), "none");
    expect(node("A")).toHaveAttribute("data-held");
    expect(node("A").style.left).toBe("120px");
    expect(onTableUpdate).not.toHaveBeenCalled();
    fireEvent.pointerUp(node("A"));
    expect(node("A")).not.toHaveAttribute("data-held");
    expect(onTableUpdate).toHaveBeenCalledTimes(1);
    expect(onTableUpdate).toHaveBeenCalledWith("a", { x: 120, y: 104 });
  });

  it("draws the table where its owner says once the drag is over, so a move that is not taken does not stay", () => {
    renderWithApp(<FloorCanvas tables={tables} mode="edit" />);
    drag(node("A"));
    expect(node("A").style.left).toBe("80px");
  });

  it("puts a table back when Escape is pressed during a drag, and when the browser takes the touch away", () => {
    const onTableUpdate = vi.fn();
    renderWithApp(<FloorCanvas tables={tables} mode="edit" onTableUpdate={onTableUpdate} />);
    drag(node("A"), "none");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(node("A").style.left).toBe("80px");
    expect(node("A")).not.toHaveAttribute("data-held");
    fireEvent.pointerUp(node("A"));
    drag(node("B"), "pointerCancel");
    expect(node("B").style.left).toBe("240px");
    expect(onTableUpdate).not.toHaveBeenCalled();
  });

  it("moves a table or a piece that has the focus one grid step with an arrow key, five with Shift", () => {
    const onTableUpdate = vi.fn();
    const onItemUpdate = vi.fn();
    renderWithApp(<FloorCanvas tables={tables} items={[item]} mode="edit" onTableUpdate={onTableUpdate} onItemUpdate={onItemUpdate} />);
    const a = screen.getByRole("group", { name: "A, 2 seats" });
    expect(a).toHaveAttribute("tabindex", "0");
    expect(a).toHaveAccessibleDescription("Use the arrow keys to move it. Hold Shift for bigger steps.");
    fireEvent.keyDown(a, { key: "ArrowRight" });
    expect(onTableUpdate).toHaveBeenLastCalledWith("a", { x: 88, y: 80 }, true);
    fireEvent.keyDown(a, { key: "ArrowUp", shiftKey: true });
    expect(onTableUpdate).toHaveBeenLastCalledWith("a", { x: 80, y: 40 }, true);
    fireEvent.keyDown(screen.getByRole("group", { name: "Plant" }), { key: "ArrowDown" });
    expect(onItemUpdate).toHaveBeenLastCalledWith("i1", { x: 400, y: 88 }, true);
  });

  it("never steps a table off the top or the left of the plan", () => {
    const onTableUpdate = vi.fn();
    renderWithApp(<FloorCanvas tables={[{ ...tables[0], posX: 0, posY: 0 }]} mode="edit" onTableUpdate={onTableUpdate} />);
    fireEvent.keyDown(screen.getByRole("group", { name: "A, 2 seats" }), { key: "ArrowLeft" });
    expect(onTableUpdate).not.toHaveBeenCalled();
  });
});

describe("onTap", () => {
  it("takes a tap or Enter on a free or a taken table in place of seating", async () => {
    const user = userEvent.setup();
    const onTap = vi.fn();
    const onSeat = vi.fn();
    const tables = [
      { id: "free", name: "F1", seats: 2, posX: 0, posY: 0, occupied: false },
      { id: "taken", name: "T2", seats: 4, posX: 120, posY: 0, occupied: true, state: "seated" as const, guestName: "Lee", partySize: 3, until: "21:00" },
    ];
    renderWithApp(<FloorCanvas tables={tables} mode="view" onTap={onTap} onSeat={onSeat} />);
    await user.click(screen.getByRole("button", { name: /F1/ }));
    screen.getByRole("button", { name: /^T2: Lee/ }).focus();
    await user.keyboard("{Enter}");
    expect(onTap.mock.calls).toEqual([["free"], ["taken"]]);
    expect(onSeat).not.toHaveBeenCalled();
  });
});
