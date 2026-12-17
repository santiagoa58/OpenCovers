import { useEffect } from "react";

/** The cards of Settings that hold something typed and not saved yet. */
const unsaved = new Set<symbol>();

const warn = (event: BeforeUnloadEvent) => event.preventDefault();

/** The browser asks before it closes or reloads the page, for as long as a card holds something not saved. */
function syncWarning() {
  if (unsaved.size > 0) window.addEventListener("beforeunload", warn);
  else window.removeEventListener("beforeunload", warn);
}

/** Whether anything typed in Settings would be lost by leaving the screen now. */
export const hasUnsavedSettings = (): boolean => unsaved.size > 0;

/**
 * A card of Settings tells here whether what is typed differs from what is saved. While it does, closing or reloading
 * the page asks first, and so does leaving Settings for another screen (see `useDashboardNavigation`).
 */
export function useUnsavedGuard(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const card = Symbol("card");
    unsaved.add(card);
    syncWarning();
    return () => {
      unsaved.delete(card);
      syncWarning();
    };
  }, [dirty]);
}
