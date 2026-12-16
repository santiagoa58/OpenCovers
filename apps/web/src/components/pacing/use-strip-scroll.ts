import { useCallback, useEffect, useRef, useState } from "react";
import type { PacingService } from "@/lib/api";
import { pacingSlotAtTime } from "@/lib/pacing";

/** The time of the slot the selected moment falls in, in the first service that has one. */
export function selectedSlotTime(services: PacingService[], selectedTime: string): string | undefined {
  return services.map((service) => pacingSlotAtTime(selectedTime, service.slots)).find(Boolean)?.slot.time;
}

/**
 * The sideways scroll of the day's strip: whether it can go either way, buttons that scroll it, and the selected
 * moment kept in view.
 */
export function useStripScroll(services: PacingService[], selectedTime: string) {
  const stripRef = useRef<HTMLElement>(null);
  const [canScrollBack, setCanScrollBack] = useState(false);
  const [canScrollForward, setCanScrollForward] = useState(false);

  const updateScrollState = useCallback(() => {
    const strip = stripRef.current;
    if (!strip) return;
    setCanScrollBack(strip.scrollLeft > 1);
    setCanScrollForward(strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1);
  }, []);

  useEffect(() => {
    updateScrollState();
    window.addEventListener("resize", updateScrollState);
    return () => window.removeEventListener("resize", updateScrollState);
  }, [updateScrollState]);

  // Keep the selected moment in view, including after a reload or a change in the time picker. New services change
  // the width of the strip, so it is measured again whether or not a moment is selected.
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const time = selectedSlotTime(services, selectedTime);
    const selected = time === undefined ? null : strip.querySelector<HTMLElement>(`[data-time="${time}"]`);
    if (selected) {
      const left = selected.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
      strip.scrollLeft = Math.max(0, left - (strip.clientWidth - selected.offsetWidth) / 2);
    }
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
