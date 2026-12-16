import type { ReactNode } from "react";
import { cn } from "cn";
import { RadioGroupCard } from "@/components/ui/radio-group";

/** One of a few choices of a radio group, drawn as a tile: a small sample of the choice above its name. */
export function Choice({ value, on, sample, children }: { value: string; on: boolean; sample: ReactNode; children: ReactNode }) {
  return (
    <RadioGroupCard
      value={value}
      className={cn(
        "flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-xl border bg-card px-2 py-2.5 text-sm font-medium",
        on ? "border-tint bg-accent text-accent-foreground ring-1 ring-tint" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {sample}
      {children}
    </RadioGroupCard>
  );
}
