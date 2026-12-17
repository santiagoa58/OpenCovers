import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { APP_THEMES } from "@/lib/app-themes";
import { ThemeProvider } from "@/lib/theme-provider";
import { renderWithApp } from "@/test/mock-api";
import { NavigationProvider } from "./navigation";
import { THEME_MODES } from "./theme-modes";
import { ThemeToggle } from "./theme-toggle";

afterEach(() => localStorage.clear());

const openMenu = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Appearance" }));
  return within(await screen.findByRole("menu"));
};

describe("the appearance menu of the top bar", () => {
  it("offers the same modes and themes as the Appearance tab of Settings, from the one shared list", async () => {
    renderWithApp(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );
    const menu = await openMenu();
    expect(THEME_MODES.map((mode) => mode.id)).toEqual(["system", "light", "dark"]);
    for (const name of ["Automatic", "Light", "Dark"]) expect(menu.getByRole("menuitem", { name })).toBeInTheDocument();
    for (const id of APP_THEMES) expect(menu.getByTestId(`theme-colors-${id}`)).toBeInTheDocument();
    expect(menu.getByRole("menuitem", { name: "Playlist Black and bright green" })).toBeInTheDocument();
  });

  it("applies a theme at once and stays open, so another can be tried", async () => {
    renderWithApp(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );
    const menu = await openMenu();
    await userEvent.click(menu.getByTestId("theme-colors-arctic"));
    expect(document.documentElement.dataset.theme).toBe("arctic");
    expect(menu.getByTestId("theme-colors-arctic")).toHaveAttribute("aria-current", "true");
  });

  it("has no link to Settings where there is no Settings screen to go to", async () => {
    renderWithApp(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );
    const menu = await openMenu();
    expect(menu.queryByRole("menuitem", { name: "All appearance settings" })).not.toBeInTheDocument();
  });

  it("ends with a link to the Appearance tab of Settings", async () => {
    const goTo = vi.fn();
    renderWithApp(
      <ThemeProvider>
        <NavigationProvider value={{ goTo }}>
          <ThemeToggle />
        </NavigationProvider>
      </ThemeProvider>,
    );
    const menu = await openMenu();
    const items = menu.getAllByRole("menuitem");
    expect(items.at(-1)).toHaveTextContent("All appearance settings");
    await userEvent.click(items.at(-1) as HTMLElement);
    expect(goTo).toHaveBeenCalledWith("setup", "appearance");
  });

  it("closes the More sheet it lives in on a phone when the link is taken", async () => {
    const goTo = vi.fn();
    const onOpenChange = vi.fn();
    renderWithApp(
      <ThemeProvider>
        <NavigationProvider value={{ goTo }}>
          <Sheet open onOpenChange={onOpenChange}>
            <SheetContent aria-describedby={undefined}>
              <SheetTitle>More</SheetTitle>
              <ThemeToggle named />
            </SheetContent>
          </Sheet>
        </NavigationProvider>
      </ThemeProvider>,
    );
    const menu = await openMenu();
    await userEvent.click(menu.getByRole("menuitem", { name: "All appearance settings" }));
    expect(goTo).toHaveBeenCalledWith("setup", "appearance");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
