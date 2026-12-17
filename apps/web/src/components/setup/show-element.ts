/** Brings a part of Settings under the tabs and marks it for a moment, so the eye lands on what was asked for. */
export function showElement(el: HTMLElement) {
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  el.scrollIntoView?.({ behavior: calm ? "auto" : "smooth", block: "start" });
  // The focus goes with it, so a keyboard or a screen reader continues from there and not from the search field.
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
  // A ring that holds for a second and fades. A block with square corners borrows the cards' rounding while it shows.
  const ring = { outline: "3px solid color-mix(in oklab, var(--tint) 55%, transparent)", outlineOffset: "4px" };
  const round = Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) > 0 ? {} : { borderRadius: "0.75rem" };
  el.animate?.(
    [{ ...ring, ...round }, { ...ring, ...round, offset: 0.6 }, { ...ring, ...round, outlineColor: "transparent" }],
    { duration: 1800, easing: "ease-out" },
  );
}
