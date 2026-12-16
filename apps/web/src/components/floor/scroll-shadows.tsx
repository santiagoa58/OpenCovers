import { cn } from "cn";

/** A shadow on each edge of the frame with more of the plan beyond it. */
export function ScrollShadows({ more }: { more: { left: boolean; right: boolean } }) {
  return (["left", "right"] as const).map((side) => (
    <div
      key={side}
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-y-0 w-6 from-foreground/15 to-transparent transition-opacity duration-base",
        side === "left" ? "left-0 bg-gradient-to-r" : "right-0 bg-gradient-to-l",
        more[side] ? "opacity-100" : "opacity-0",
      )}
    />
  ));
}
