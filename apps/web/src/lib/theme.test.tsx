import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, useTheme } from "./theme";

function Probe() {
  const { theme, resolvedTheme, setTheme, colors, setColors } = useTheme();
  return (
    <>
      <output data-testid="colors">{colors}</output>
      <button type="button" onClick={() => setColors("playlist")}>Playlist</button>
      <button type="button" onClick={() => setColors("ink")}>Ink</button>
      <output data-testid="preference">{theme}</output>
      <output data-testid="resolved">{resolvedTheme}</output>
      <button type="button" onClick={() => setTheme("system")}>System</button>
      <button type="button" onClick={() => setTheme("dark")}>Dark</button>
      <button type="button" onClick={() => setTheme("light")}>Light</button>
    </>
  );
}

function mockSystem(initial: boolean) {
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const media = {
    matches: initial,
    addEventListener: (_name: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
    removeEventListener: (_name: string, listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener),
  };
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue(media));
  return (dark: boolean) => {
    media.matches = dark;
    act(() => {
      for (const listener of listeners) listener({ matches: dark } as MediaQueryListEvent);
    });
  };
}

describe("device-aware theme", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.removeItem("theme");
    localStorage.removeItem("theme-colors");
    document.documentElement.classList.remove("dark");
    delete document.documentElement.dataset.theme;
  });

  it("starts in the neutral colour theme and marks the page with it", async () => {
    mockSystem(false);
    render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByTestId("colors")).toHaveTextContent("ink");
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("ink"));
  });

  it("keeps a chosen colour theme on the device, and forgets it when the default is chosen again", async () => {
    mockSystem(false);
    render(<ThemeProvider><Probe /></ThemeProvider>);
    act(() => screen.getByText("Playlist").click());
    expect(localStorage.getItem("theme-colors")).toBe("playlist");
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("playlist"));
    act(() => screen.getByText("Ink").click());
    expect(localStorage.getItem("theme-colors")).toBeNull();
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("ink"));
  });

  it("falls back to the neutral theme when the stored name is not one of the themes", () => {
    mockSystem(false);
    localStorage.setItem("theme-colors", "no-such-theme");
    render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByTestId("colors")).toHaveTextContent("ink");
  });

  it("defaults to the device and reacts when its appearance changes", async () => {
    const changeSystem = mockSystem(true);
    render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByTestId("preference")).toHaveTextContent("system");
    expect(screen.getByTestId("resolved")).toHaveTextContent("dark");
    await waitFor(() => expect(document.documentElement).toHaveClass("dark"));
    changeSystem(false);
    expect(screen.getByTestId("resolved")).toHaveTextContent("light");
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("preserves explicit overrides until System is selected again", async () => {
    const changeSystem = mockSystem(false);
    render(<ThemeProvider><Probe /></ThemeProvider>);
    act(() => screen.getByText("Dark").click());
    expect(localStorage.getItem("theme")).toBe("dark");
    changeSystem(true);
    changeSystem(false);
    expect(screen.getByTestId("resolved")).toHaveTextContent("dark");
    act(() => screen.getByText("System").click());
    expect(localStorage.getItem("theme")).toBeNull();
    expect(screen.getByTestId("resolved")).toHaveTextContent("light");
  });

  it("hydrates a previously selected manual preference", () => {
    mockSystem(true);
    localStorage.setItem("theme", "light");
    render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByTestId("preference")).toHaveTextContent("light");
    expect(screen.getByTestId("resolved")).toHaveTextContent("light");
  });
});
