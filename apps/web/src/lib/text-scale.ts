import { useSyncExternalStore } from "react";

/**
 * How much larger than usual the person has set their text: 1 at the usual size, 1.5 at 150%. The page follows the
 * phone's text size (`<meta name="text-scale">` in index.html), which the browser applies to the root font size; a
 * drawing laid out in pixels, such as the floor plan, reads it here to grow by the same amount.
 */
export function textScale(): number {
  if (typeof document === "undefined") return 1;
  const px = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Number.isFinite(px) && px > 0 ? Math.round((px / 16) * 100) / 100 : 1;
}

function subscribe(notify: () => void): () => void {
  // A change of the text size reaches the page as a resize; coming back from the phone's settings as a visibility change.
  window.addEventListener("resize", notify);
  document.addEventListener("visibilitychange", notify);
  return () => {
    window.removeEventListener("resize", notify);
    document.removeEventListener("visibilitychange", notify);
  };
}

export function useTextScale(): number {
  return useSyncExternalStore(subscribe, textScale, () => 1);
}
