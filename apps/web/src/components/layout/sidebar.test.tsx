import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BottomNav } from "@/components/layout/bottom-nav";
import { inMenu, viewLabel } from "@/components/layout/nav-items";
import { MobileNav, Sidebar } from "@/components/layout/app-sidebar";
import { ThemeProvider } from "@/lib/theme-provider";
import { useUiStore } from "@/stores/ui-store";
import { renderWithApp } from "@/test/mock-api";

/** The links and buttons of a navigation bar, in the order they are drawn. */
const entriesOf = (testId: string) => [...screen.getByTestId(testId).querySelectorAll("a, button")];

describe("Sidebar", () => {
  it("collapses to icons but keeps every entry reachable by name", async () => {
    useUiStore.setState({ sidebarCollapsed: false });
    renderWithApp(<Sidebar active="agenda" onSelect={() => {}} role="admin" />);
    await userEvent.click(screen.getByRole("button", { name: "Collapse sidebar" }));
    expect(useUiStore.getState().sidebarCollapsed).toBe(true);
    expect(screen.getByRole("link", { name: "Agenda" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeInTheDocument();
    useUiStore.setState({ sidebarCollapsed: false });
  });

  it("marks the active view", () => {
    renderWithApp(<Sidebar active="floor" onSelect={() => {}} />);
    expect(screen.getByRole("link", { name: "Floor" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Agenda" })).not.toHaveAttribute("aria-current");
    expect(screen.queryByRole("link", { name: "Pacing" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Pre-shift" })).not.toBeInTheDocument();
  });

  it("does not list the free times, which are part of booking and not a place to go", () => {
    renderWithApp(<Sidebar active="availability" onSelect={() => {}} role="admin" />);
    expect(screen.queryByRole("link", { name: "Availability" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Free times" })).not.toBeInTheDocument();
    // On that screen no entry is the current one.
    for (const item of screen.getAllByRole("link")) expect(item).not.toHaveAttribute("aria-current");
    expect(inMenu("availability")).toBe(false);
    expect(inMenu("setup")).toBe(true);
    expect(viewLabel("availability")).toBe("Free times");
  });
});

describe("the Plan entry", () => {
  it("is in the sidebar right after Agenda", () => {
    renderWithApp(<Sidebar active="floor" onSelect={() => {}} role="write" />);
    const names = screen.getAllByRole("link").map((link) => link.textContent);
    expect(names.indexOf("Plan")).toBe(names.indexOf("Agenda") + 1);
    expect(viewLabel("plan")).toBe("Plan");
  });

  it("is left out for someone who can only read", () => {
    renderWithApp(<Sidebar active="floor" onSelect={() => {}} role="read" />);
    expect(screen.queryByRole("link", { name: "Plan" })).not.toBeInTheDocument();
  });

  it("sits in the bottom bar between the + and the waitlist, and is lit on its screen", async () => {
    const onSelect = vi.fn();
    renderWithApp(<BottomNav active="plan" onSelect={onSelect} onAdd={() => {}} onMore={() => {}} />);
    const labels = entriesOf("bottom-nav").map((entry) => entry.getAttribute("aria-label") ?? entry.textContent);
    expect(labels).toEqual(["Floor", "Agenda", "Add a reservation or a walk-in", "Plan", "Waitlist", "More"]);
    expect(screen.getByRole("link", { name: "Plan" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "More" })).not.toHaveAttribute("aria-current");
    await userEvent.click(screen.getByRole("link", { name: "Plan" }));
    expect(onSelect).toHaveBeenCalledWith("plan");
  });

  it("is not in the bottom bar of someone who can only read", () => {
    renderWithApp(<BottomNav active="floor" onSelect={() => {}} planning={false} onMore={() => {}} />);
    expect(screen.queryByRole("link", { name: "Plan" })).not.toBeInTheDocument();
    expect(entriesOf("bottom-nav")).toHaveLength(4);
  });
});

describe("BottomNav", () => {
  it("lights More for a screen kept in its menu", () => {
    renderWithApp(<BottomNav active="setup" onSelect={() => {}} onAdd={() => {}} onMore={() => {}} />);
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("aria-current", "page");
  });

  it("lights nothing on the free times, which are in no menu", () => {
    renderWithApp(<BottomNav active="availability" onSelect={() => {}} onAdd={() => {}} onMore={() => {}} />);
    for (const item of entriesOf("bottom-nav")) expect(item).not.toHaveAttribute("aria-current");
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
    expect(screen.queryByRole("link", { name: "Availability" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Free times" })).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole("link", { name: "Waitlist" }));
    expect(onSelect).toHaveBeenCalledWith("waitlist");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
