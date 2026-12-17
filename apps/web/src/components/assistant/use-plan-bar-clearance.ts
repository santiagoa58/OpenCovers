import { useEffect, useState } from "react";

/** The bar that holds the seating plan's buttons above the bottom navigation, which the collapsed assistant must not cover. */
const PLAN_BAR = '[data-testid="plan-bar"]';

/** How far the top of the plan's bar is from the bottom of the window, or 0 where there is none. */
function planBarHeightFromBottom(): number {
  const bar = document.querySelector(PLAN_BAR);
  return bar ? Math.max(0, Math.round(window.innerHeight - bar.getBoundingClientRect().top)) : 0;
}

/**
 * Where the plan's bar stands, so a bar of the assistant docked at the bottom sits above it. The plan's bar sticks above
 * the bottom navigation as the page scrolls, and comes and goes with the plan, so it is looked at again then.
 */
export function usePlanBarClearance(active: boolean): number {
  const [clearance, setClearance] = useState(0);
  useEffect(() => {
    if (!active) return;
    const measure = () => setClearance(planBarHeightFromBottom());
    measure();
    const changes = new MutationObserver(measure);
    changes.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", measure);
    document.addEventListener("scroll", measure, true);
    return () => {
      changes.disconnect();
      window.removeEventListener("resize", measure);
      document.removeEventListener("scroll", measure, true);
    };
  }, [active]);
  return clearance;
}
