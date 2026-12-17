import type { ReactNode } from "react";
import { cn } from "cn";

/** One of a few choices, drawn as a tile: a small sample of the choice above its name. */
export function Choice({ pressed, onClick, sample, children }: { pressed: boolean; onClick: () => void; sample: ReactNode; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-xl border bg-card px-2 py-2.5 text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        pressed ? "border-tint bg-accent text-accent-foreground ring-1 ring-tint" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {sample}
      {children}
    </button>
  );
}
