import { useTheme } from "@/lib/theme-context";

/** Shows the theme and has a button for each choice, to try the theme provider. */
export function Probe() {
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
