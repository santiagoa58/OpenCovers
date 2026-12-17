// The theme lives in three files so that the provider (a component) and the hook (not one) can sit apart.
export { ThemeProvider } from "./theme-provider";
export { useTheme, type Theme, type ThemePreference } from "./theme-context";
