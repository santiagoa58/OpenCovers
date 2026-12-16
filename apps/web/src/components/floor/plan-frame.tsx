import type { ReactNode, RefObject } from "react";
import { cn } from "cn";
import { useT } from "@/i18n";
import { FLOOR_DOTS, FLOOR_GRID } from "./canvas-styles";
import type { Zoom } from "./plan-layout";
import { PlanZoomBar } from "./plan-zoom-bar";
import { ScrollShadows } from "./scroll-shadows";

/** How the plan is drawn on the screen, as `usePlanView` works it out. */
export interface PlanFrameView {
  frameRef: RefObject<HTMLDivElement | null>;
  more: { left: boolean; right: boolean };
  updateMore: () => void;
  setZoomChoice: (zoom: Zoom) => void;
  naturalWidth: number;
  naturalHeight: number;
  fit: number;
  zoom: Zoom;
  scale: number;
  canvasWidth: number;
}

/** The size and floor of the canvas: drawn scaled from its top left corner, or at its real size. */
function canvasStyle(view: PlanFrameView, arranging: boolean): React.CSSProperties {
  const size =
    view.scale !== 1
      ? { width: view.canvasWidth, height: view.naturalHeight, transform: `scale(${view.scale})` }
      : { minWidth: view.naturalWidth, height: view.naturalHeight };
  return { ...size, ...(arranging ? FLOOR_DOTS : FLOOR_GRID) };
}

/** The frame the plan scrolls in, the canvas the tables and pieces are drawn on, and the zoom bar under it. */
export function PlanFrame({
  view,
  canvasRef,
  arranging,
  hintId,
  onDeselect,
  children,
}: {
  view: PlanFrameView;
  canvasRef: RefObject<HTMLDivElement | null>;
  arranging: boolean;
  hintId: string;
  onDeselect: () => void;
  children: ReactNode;
}) {
  const tr = useT();
  const scaled = view.scale !== 1;
  return (
    <div className="overflow-hidden rounded-xl border bg-floor">
      <div className="relative">
        <div
          ref={view.frameRef}
          data-testid="floor-frame"
          // While it is arranged, a tall plan scrolls inside a frame shorter than the screen: tables take the finger
          // there, so there must always be page above or below the plan to scroll the page with.
          className={cn("overflow-x-auto overscroll-x-contain", arranging && "max-h-[70svh] overflow-y-auto")}
          onScroll={view.updateMore}
        >
          <div style={scaled ? { width: view.canvasWidth * view.scale, height: view.naturalHeight * view.scale, overflow: "hidden" } : undefined}>
            <div
              ref={canvasRef}
              data-testid="floor-canvas"
              className={cn("relative bg-floor", scaled ? "origin-top-left" : "w-full")}
              style={canvasStyle(view, arranging)}
              onPointerDown={(e) => {
                if (arranging && e.target === e.currentTarget) onDeselect();
              }}
            >
              {arranging && (
                <span id={hintId} className="sr-only">
                  {tr("floor.arrange.keysHint")}
                </span>
              )}
              {children}
            </div>
          </div>
        </div>
        <ScrollShadows more={view.more} />
      </div>
      {view.fit < 1 && <PlanZoomBar zoom={view.zoom} fit={view.fit} onZoom={view.setZoomChoice} />}
    </div>
  );
}
