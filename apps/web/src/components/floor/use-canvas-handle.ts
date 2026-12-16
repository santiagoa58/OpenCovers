import { useImperativeHandle, type Ref, type RefObject } from "react";
import type { FloorCanvasHandle } from "./canvas-model";
import { visiblePart } from "./plan-layout";

/** Answers the editor: what part of the plan is on the screen, and bringing a piece into view. */
export function useCanvasHandle(
  handle: Ref<FloorCanvasHandle> | undefined,
  canvasRef: RefObject<HTMLDivElement | null>,
  frameRef: RefObject<HTMLDivElement | null>,
  plan: { scale: number; cropX: number; cropY: number },
) {
  const { scale, cropX, cropY } = plan;
  useImperativeHandle(
    handle,
    () => ({
      visibleArea(bottom) {
        const canvas = canvasRef.current?.getBoundingClientRect();
        const frame = frameRef.current?.getBoundingClientRect();
        if (!canvas || !frame || frame.width === 0) return null;
        return visiblePart(canvas, frame, bottom, { scale, cropX, cropY });
      },
      reveal(key) {
        const node = canvasRef.current?.querySelector(`[data-node="${CSS.escape(key)}"]`);
        node?.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "smooth" });
      },
    }),
    [canvasRef, frameRef, scale, cropX, cropY],
  );
}
