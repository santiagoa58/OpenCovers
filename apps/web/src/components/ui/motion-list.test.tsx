import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AnimatedRow, AnimatedRows } from "./motion-list";
import { MotionProvider } from "./motion-provider";

function List({ names }: { names: string[] }) {
  return (
    <MotionProvider>
      <ul className="relative">
        <AnimatedRows>
          {names.map((name) => (
            <AnimatedRow key={name}>
              <button type="button">{name}</button>
            </AnimatedRow>
          ))}
        </AnimatedRows>
      </ul>
    </MotionProvider>
  );
}

describe("AnimatedRows", () => {
  it("shows the rows it starts with, and a row added later", async () => {
    const { rerender } = render(<List names={["Garcia", "Okafor"]} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    rerender(<List names={["Garcia", "Okafor", "Patel"]} />);
    expect(await screen.findByRole("button", { name: "Patel" })).toBeVisible();
  });

  it("takes a row out once it has left", async () => {
    const { rerender } = render(<List names={["Garcia", "Okafor", "Patel"]} />);
    rerender(<List names={["Garcia", "Patel"]} />);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Okafor" })).not.toBeInTheDocument());
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("folds a leaving row shut, so what is under it closes the gap with it", async () => {
    const { rerender } = render(<List names={["Garcia", "Okafor", "Patel"]} />);
    // Motion's features load after the first paint, as in the app.
    await new Promise((resolve) => setTimeout(resolve, 50));
    const okafor = screen.getByRole("button", { name: "Okafor" }).closest("li") as HTMLElement;
    rerender(<List names={["Garcia", "Patel"]} />);
    await waitFor(() => expect(okafor.style.overflow).toBe("hidden"));
    await waitFor(() => expect(okafor).not.toBeInTheDocument());
  });

  it("keeps the focus where it was when another row leaves", async () => {
    const { rerender } = render(<List names={["Garcia", "Okafor", "Patel"]} />);
    const patel = screen.getByRole("button", { name: "Patel" });
    act(() => patel.focus());
    rerender(<List names={["Okafor", "Patel"]} />);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Garcia" })).not.toBeInTheDocument());
    expect(patel).toHaveFocus();
  });
});
