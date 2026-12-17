import { useEffect, useRef, useState } from "react";

/**
 * Whether a table's reservation card is open, with the timer that opens it on hover and closes it on leave. While the
 * table is dragged the card stays closed.
 */
export function useCardOpen() {
  const [open, setOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dragging = useRef(false);
  // The card takes the focus when it opens: it was opened with Enter.
  const focusCard = useRef(false);
  const lastPointer = useRef("mouse");

  useEffect(() => () => clearTimeout(timer.current), []);

  function schedule(next: boolean, delay: number) {
    clearTimeout(timer.current);
    if (next && dragging.current) return;
    timer.current = setTimeout(() => setOpen(next), delay);
  }

  function show() {
    clearTimeout(timer.current);
    if (!dragging.current) setOpen(true);
  }

  function hide() {
    clearTimeout(timer.current);
    focusCard.current = false;
    setOpen(false);
  }

  const stopTimer = () => clearTimeout(timer.current);

  const inCard = (node: EventTarget | null) => node instanceof Node && Boolean(contentRef.current?.contains(node));

  return { open, contentRef, dragging, focusCard, lastPointer, schedule, show, hide, stopTimer, inCard };
}

export type CardOpen = ReturnType<typeof useCardOpen>;
