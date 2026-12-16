import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BottomNav } from "@/components/layout/bottom-nav";
import { inMenu, viewLabel } from "@/components/layout/nav-items";
import { MobileNav, Sidebar } from "@/components/layout/app-sidebar";
import { ThemeProvider } from "@/lib/theme-provider";
import { useUiStore } from "@/stores/ui-store";
import { renderWithApp } from "@/test/mock-api";

describe("Sidebar", () => {
  it("collapses to icons but keeps every entry reachable by name", async () => {
    useUiStore.setState({ sidebarCollapsed: false });
    renderWithApp(<Sidebar active="agenda" onSelect={() => {}} role="admin" />);
    await userEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(useUiStore.getState().sidebarCollapsed).toBe(true);
    expect(screen.getByRole("button", { name: "Agenda" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    useUiStore.setState({ sidebarCollapsed: false });
  });

  it("marks the active view", () => {
    renderWithApp(<Sidebar active="floor" onSelect={() => {}} />);
    expect(screen.getByRole("button", { name: "Floor" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Agenda" })).not.toHaveAttribute("aria-current");
    expect(screen.queryByRole("button", { name: "Pacing" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pre-shift" })).not.toBeInTheDocument();
  });

  it("does not list the free times, which are part of booking and not a place to go", () => {
    renderWithApp(<Sidebar active="availability" onSelect={() => {}} role="admin" />);
    expect(screen.queryByRole("button", { name: "Availability" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Free times" })).not.toBeInTheDocument();
    // On that screen no entry is the current one.
    for (const item of screen.getAllByRole("button")) expect(item).not.toHaveAttribute("aria-current");
    expect(inMenu("availability")).toBe(false);
    expect(inMenu("setup")).toBe(true);
    expect(viewLabel("availability")).toBe("Free times");
  });
});

describe("BottomNav", () => {
  it("lights More for a screen kept in its menu", () => {
    renderWithApp(<BottomNav active="setup" onSelect={() => {}} onAdd={() => {}} onMore={() => {}} />);
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("aria-current", "page");
  });

  it("lights nothing on the free times, which are in no menu", () => {
    renderWithApp(<BottomNav active="availability" onSelect={() => {}} onAdd={() => {}} onMore={() => {}} />);
    for (const item of screen.getAllByRole("button")) expect(item).not.toHaveAttribute("aria-current");
  });
});

describe("MobileNav", () => {
  it("selects a view and closes the drawer", async () => {
    const onSelect = vi.fn();
    const onOpenChange = vi.fn();
    renderWithApp(
      <ThemeProvider>
        <MobileNav open onOpenChange={onOpenChange} active="agenda" onSelect={onSelect} />
      </ThemeProvider>,
    );
    // On a phone the language and the appearance are chosen here, named in full.
    expect(await screen.findByRole("button", { name: "Language: English" })).toHaveTextContent("English");
    expect(screen.getByRole("button", { name: "Appearance" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Availability" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Free times" })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Waitlist" }));
    expect(onSelect).toHaveBeenCalledWith("waitlist");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
