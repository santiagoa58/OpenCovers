import { useCallback, useEffect, useRef, useState } from "react";
import type { PacingService } from "@/lib/api";

/**
 * The sideways scroll of the day's strip: whether it can go either way, buttons that scroll it, and the selected
 * moment kept in view.
 */
export function useStripScroll(services: PacingService[], selectedTime: string) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [canScrollBack, setCanScrollBack] = useState(false);
  const [canScrollForward, setCanScrollForward] = useState(false);

  const updateScrollState = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) return;
    setCanScrollBack(strip.scrollLeft > 1);
    setCanScrollForward(strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the strip is measured again when the services, and so its width, change
  useEffect(() => {
    updateScrollState();
    window.addEventListener("resize", updateScrollState);
    return () => window.removeEventListener("resize", updateScrollState);
  }, [services, updateScrollState]);

  // Keep the selected moment in view, including after a reload or a change in the time picker.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the selected moment is read from the page, which changes with these values
  useEffect(() => {
    const strip = stripRef.current;
    const selected = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !selected) return;
    const left = selected.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
    strip.scrollLeft = Math.max(0, left - (strip.clientWidth - selected.offsetWidth) / 2);
    updateScrollState();
  }, [selectedTime, services, updateScrollState]);

  const scroll = (direction: -1 | 1) => {
    const strip = stripRef.current;
    if (!strip) return;
    const distance = Math.max(150, strip.clientWidth * 0.7) * direction;
    if (typeof strip.scrollBy === "function") {
      strip.scrollBy({ left: distance, behavior: "smooth" });
    } else {
      strip.scrollLeft += distance;
      updateScrollState();
    }
  };

  return { stripRef, canScrollBack, canScrollForward, updateScrollState, scroll };
}
