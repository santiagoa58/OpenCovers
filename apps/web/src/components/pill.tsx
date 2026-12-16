import type { ReactNode } from "react";
import { cn } from "cn";

export type PillTone = "info" | "success" | "warning" | "danger" | "muted" | "primary";

const TONES: Record<PillTone, { pill: string; dot: string }> = {
  info: { pill: "bg-info-soft text-info", dot: "bg-info" },
  success: { pill: "bg-success-soft text-success", dot: "bg-success" },
  warning: { pill: "bg-warning-soft text-warning", dot: "bg-warning" },
  danger: { pill: "bg-danger-soft text-destructive", dot: "bg-destructive" },
  muted: { pill: "bg-muted text-muted-foreground", dot: "bg-muted-foreground" },
  // Solid, for the one pill of a list that is the next thing to act on.
  primary: { pill: "bg-primary text-primary-foreground", dot: "bg-primary-foreground" },
};

/** Small rounded label whose color carries the meaning (the text still says it). */
export function Pill({
  tone,
  dot = false,
  className,
  children,
}: {
  tone: PillTone;
  dot?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const t = TONES[tone];
  return (
    <span
      className={cn(
        // With very large text a long pill wraps inside its row instead of pushing the row wider than the screen.
        "inline-flex w-fit max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors duration-base max-2xs:rounded-xl max-2xs:whitespace-normal",
        t.pill,
        className,
      )}
    >
      {dot && <span aria-hidden="true" className={cn("size-1.5 rounded-full transition-colors duration-base", t.dot)} />}
      {children}
    </span>
  );
}
