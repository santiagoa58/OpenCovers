import type { PacingLevel } from "@/lib/pacing";

export const LEVEL: Record<PacingLevel, { bar: string; text: string; swatch: string }> = {
  empty: { bar: "bg-muted", text: "text-muted-foreground", swatch: "bg-muted" },
  low: { bar: "bg-success", text: "text-success", swatch: "bg-success" },
  medium: { bar: "bg-warning", text: "text-warning", swatch: "bg-warning" },
  high: { bar: "bg-destructive", text: "text-destructive", swatch: "bg-destructive" },
};
