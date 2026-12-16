import { useEffect, useRef, type RefObject } from "react";
import { nodeKey, type FloorCanvasHandle } from "@/components/floor/canvas-model";
import { useT } from "@/i18n";
import { toast } from "@/lib/toast";
import { countChanges, useFloorDraftStore, type applyDraft } from "./floor-draft";

type ElementRef = RefObject<HTMLElement | null>;

export const UNSAVED_TOAST = "floor-layout-unsaved";

/**
 * A layout left unsaved on another tab or screen is still here on return. The editor is at the foot of a long
 * page, so while its bar is off the screen a notice says so and leads to it. Said once, when the editor comes on the page.
 */
export function useUnsavedReminder(venueId: string, cardRef: ElementRef, barRef: ElementRef) {
  const t = useT();
  const translate = useRef(t);
  translate.current = t;
  useEffect(() => {
    const store = useFloorDraftStore.getState();
    const left = store.sessions[venueId];
    const unsaved = left ? countChanges(left.draft) : 0;
    const remind = () =>
      toast.warning(translate.current("floor.arrange.resumed", { count: unsaved }), {
        id: UNSAVED_TOAST,
        duration: 10_000,
        action: {
          label: translate.current("floor.arrange.show"),
          onClick: () => cardRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
        },
      });
    let watcher: IntersectionObserver | undefined;
    if (unsaved > 0 && barRef.current && typeof IntersectionObserver !== "undefined") {
      watcher = new IntersectionObserver(([entry]) => {
        if (entry?.isIntersecting) {
          toast.dismiss(UNSAVED_TOAST);
          watcher?.disconnect();
        } else remind();
      });
      watcher.observe(barRef.current);
    } else if (unsaved > 0) remind();
    return () => {
      watcher?.disconnect();
      toast.dismiss(UNSAVED_TOAST);
      // Arranging that changed nothing is not worth keeping: on return the plan is a picture again.
      const now = useFloorDraftStore.getState().sessions[venueId];
      if (now && countChanges(now.draft) === 0) useFloorDraftStore.getState().end(venueId);
    };
  }, [venueId, cardRef, barRef]);
}

/**
 * The button that was pressed leaves the page with the change of state, so the focus goes to the one that takes
 * its place. Not on arrival: a draft that was waiting must not pull the focus down the page.
 */
export function useFocusAfterSwap(arranging: boolean, addRef: ElementRef, startRef: ElementRef) {
  const wasArranging = useRef(arranging);
  useEffect(() => {
    if (wasArranging.current === arranging) return;
    wasArranging.current = arranging;
    (arranging ? addRef : startRef).current?.focus({ preventScroll: true });
  }, [arranging, addRef, startRef]);
}

/** A new piece may have landed outside the part of the plan that is on the screen: scrolls it into view once the plan has drawn it. */
export function useRevealSelected(
  selected: string | null,
  shown: ReturnType<typeof applyDraft>,
  revealRef: RefObject<string | null>,
  canvasRef: RefObject<FloorCanvasHandle | null>,
) {
  const drawn = selected !== null && shown.items.some((item) => nodeKey("item", item.id) === selected);
  useEffect(() => {
    if (!selected || !drawn || revealRef.current !== selected) return;
    revealRef.current = null;
    canvasRef.current?.reveal(selected);
  }, [selected, drawn, revealRef, canvasRef]);
}
