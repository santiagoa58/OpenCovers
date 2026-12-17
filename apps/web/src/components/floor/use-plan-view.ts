import { useCallback, useEffect, useRef, useState } from "react";
import { useTextScale } from "@/lib/text-scale";
import type { CanvasItem, CanvasTable } from "./canvas-model";
import { planScale, planSize, type PlanPlacement, type Zoom } from "./plan-layout";

/**
 * How the plan sits on the screen: the frame it scrolls in, the size it is drawn at, and whether there is more of it
 * to the left or right of the frame, which the edges then show with a shadow.
 */
export function usePlanView({
  tables,
  items,
  mode,
  placement,
  heldScale,
}: {
  tables: CanvasTable[];
  items: CanvasItem[];
  mode: "view" | "edit";
  placement: PlanPlacement;
  heldScale: number | null;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [frameWidth, setFrameWidth] = useState(0);
  const [more, setMore] = useState({ left: false, right: false });
  const [zoomChoice, setZoomChoice] = useState<Zoom | null>(null);
  const text = useTextScale();

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setFrameWidth(frame.clientWidth));
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const updateMore = useCallback(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const left = frame.scrollLeft > 1;
    const right = frame.scrollLeft + frame.clientWidth < frame.scrollWidth - 1;
    setMore((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  const size = planSize(tables, items, mode, placement);
  const shown = planScale({ frameWidth, naturalWidth: size.naturalWidth, text, mode, zoomChoice, heldScale });

  // The overflow is read from the live DOM, so it is measured again after every drawing: the frame, the plan or its
  // scale may have changed. An unchanged answer keeps the old state, so this does not draw the plan again.
  useEffect(() => {
    updateMore();
  });

  return { frameRef, more, updateMore, setZoomChoice, ...size, ...shown };
}
