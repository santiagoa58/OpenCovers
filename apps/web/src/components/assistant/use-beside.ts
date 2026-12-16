import { useSyncExternalStore } from "react";

/**
 * From this width there is room for the panel as a column beside the screen, which stays in use. Below it the panel
 * would cover live controls (the bottom bar, the tables on the right, a row's actions), so it is a dialog: the whole
 * screen on a phone, a drawer on the right with the screen dimmed behind it on a tablet.
 */
const BESIDE = "(min-width: 1280px)";

export function useBeside(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia?.(BESIDE);
      media?.addEventListener("change", notify);
      return () => media?.removeEventListener("change", notify);
    },
    () => window.matchMedia?.(BESIDE).matches ?? true,
  );
}
