import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AppLink } from "./app-link";

describe("AppLink", () => {
  it("points at its address and keeps a plain click in the app", async () => {
    const onNavigate = vi.fn();
    render(<AppLink href="/?view=agenda" onNavigate={onNavigate}>Agenda</AppLink>);
    expect(screen.getByRole("link", { name: "Agenda" })).toHaveAttribute("href", "/?view=agenda");
    await userEvent.click(screen.getByRole("link", { name: "Agenda" }));
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it("leaves a click with a modifier key to the browser, which opens the address in a new tab", async () => {
    const onNavigate = vi.fn();
    render(<AppLink href="/?view=agenda" onNavigate={onNavigate}>Agenda</AppLink>);
    const user = userEvent.setup();
    await user.keyboard("{Control>}");
    await user.click(screen.getByRole("link", { name: "Agenda" }));
    await user.keyboard("{/Control}");
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
