// Apply the stored choices before React paints the page: light or dark (or the device's own), and the colour theme.
// The theme names here are the ones in src/lib/app-themes.ts; a test keeps the two lists the same.
var THEMES = ["ink", "aubergine", "playlist", "arctic", "twilight"];
try {
  const stored = localStorage.getItem("theme");
  const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  document.documentElement.classList.toggle("dark", stored === "dark" || (stored !== "light" && systemDark));
  const colors = localStorage.getItem("theme-colors");
  document.documentElement.dataset.theme = THEMES.includes(colors) ? colors : "ink";
} catch {
  document.documentElement.classList.toggle("dark", window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false);
}
