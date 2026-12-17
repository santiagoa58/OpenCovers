import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Table } from "@/lib/api";
import { renderWithApp } from "@/test/mock-api";
import { ExtraTableDialog } from "./extra-table-dialog";

const others: Table[] = [{ id: "t1", name: "Terrace", seats: 2, zone: "", shape: "square", posX: 0, posY: 0, rotation: 0 } as Table];

describe("ExtraTableDialog", () => {
  it("puts the focus on the first field that is wrong, and ties the message to it", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    renderWithApp(<ExtraTableDialog spare={[]} others={others} onSave={onSave} onClose={() => {}} />);
    const name = screen.getByLabelText("Name");
    await user.clear(name);
    await user.click(screen.getByRole("button", { name: "Add table" }));
    await waitFor(() => expect(name).toHaveFocus());
    expect(name).toHaveAttribute("aria-invalid", "true");
    const message = screen.getByRole("alert");
    expect(name.getAttribute("aria-describedby")).toBe(message.id);
    expect(onSave).not.toHaveBeenCalled();
  });
});
