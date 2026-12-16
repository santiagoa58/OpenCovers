import { type ReactNode, useState } from "react";
import { cn } from "cn";

/**
 * A number that shows it changed: the new value rises into place (only fades, with less motion). The value a screen
 * opens with just shows; only a change is animated. `children` is what is drawn when it is not `value` itself (a
 * count with its words, a formatted time).
 */
export function Ticker({ value, children, className }: { value: string | number; children?: ReactNode; className?: string }) {
  const [shown, setShown] = useState(value);
  const [moved, setMoved] = useState(false);
  if (value !== shown) {
    setShown(value);
    setMoved(true);
  }
  return (
    <span key={String(value)} data-slot="ticker" className={cn("inline-block", moved && "animate-tick", className)}>
      {children ?? value}
    </span>
  );
}
