import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { DEFAULT_APP_THEME, isAppTheme, type AppTheme } from "./app-themes";

export type Theme = "light" | "dark";
export type ThemePreference = Theme | "system";

const STORAGE_KEY = "theme";
/** The colour theme is kept on the device, like light and dark: it is a matter of taste and of the room's light. */
const COLORS_KEY = "theme-colors";
const MEDIA_QUERY = "(prefers-color-scheme: dark)";

function readPreference(): ThemePreference {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

function readColors(): AppTheme {
  try {
    const value = localStorage.getItem(COLORS_KEY);
    return isAppTheme(value) ? value : DEFAULT_APP_THEME;
  } catch {
    return DEFAULT_APP_THEME;
  }
}

function systemPrefersDark(): boolean {
  return window.matchMedia?.(MEDIA_QUERY).matches ?? false;
}

interface ThemeContextValue {
  theme: ThemePreference;
  resolvedTheme: Theme;
  setTheme: (theme: ThemePreference) => void;
  /** The colour theme: one named set of colours with a light and a dark palette. */
  colors: AppTheme;
  setColors: (colors: AppTheme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(readPreference);
  const [colors, setColorsState] = useState<AppTheme>(readColors);
  const [systemDark, setSystemDark] = useState(systemPrefersDark);
  const resolvedTheme: Theme = theme === "system" ? (systemDark ? "dark" : "light") : theme;

  useEffect(() => {
    document.documentElement.classList.toggle("dark", resolvedTheme === "dark");
    document.documentElement.dataset.theme = colors;
    // A phone paints its own bars with this colour: the paper of the palette in use (`--background` in themes.css).
    const paper = getComputedStyle(document.documentElement).getPropertyValue("--background").trim();
    if (paper) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", paper);
  }, [resolvedTheme, colors]);

  useEffect(() => {
    const media = window.matchMedia?.(MEDIA_QUERY);
    if (!media) return;
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const setTheme = useCallback((next: ThemePreference) => {
    try {
      if (next === "system") localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Without storage the setting applies until this session ends.
    }
    setThemeState(next);
  }, []);

  const setColors = useCallback((next: AppTheme) => {
    try {
      if (next === DEFAULT_APP_THEME) localStorage.removeItem(COLORS_KEY);
      else localStorage.setItem(COLORS_KEY, next);
    } catch {
      // Without storage the choice applies until this session ends.
    }
    setColorsState(next);
  }, []);

  const value = useMemo(
    () => ({ theme, resolvedTheme, setTheme, colors, setColors }),
    [theme, resolvedTheme, setTheme, colors, setColors],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside ThemeProvider");
  return value;
}
