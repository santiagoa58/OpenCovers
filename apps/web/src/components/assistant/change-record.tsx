import type { ComponentType, ReactNode } from "react";
import { cn } from "cn";
import { Pill } from "@/components/pill";

export type Tone = "success" | "danger" | "warning" | "muted";

const EDGE: Record<Tone, string> = {
  success: "before:bg-success",
  danger: "before:bg-destructive",
  warning: "before:bg-warning",
  muted: "before:bg-border",
};

/**
 * The record of a decided change. Its state is said three ways, so it cannot be misread: in words (the label),
 * by its icon, and by its colour (the label and the edge of the record).
 */
export function ChangeRecord({
  tone,
  icon: Icon,
  spin = false,
  status,
  title,
  who,
  note,
  more,
  action,
  alert = false,
  struck = false,
  quiet = false,
  children,
}: {
  tone: Tone;
  icon: ComponentType<{ className?: string }>;
  spin?: boolean;
  /** The state in words: "Applied", "Not applied · dismissed", "Couldn't apply"… */
  status: string;
  title: string;
  who?: string;
  note?: string;
  /** A way on from the change (to the screen that shows it), under what it says. */
  more?: ReactNode;
  action?: ReactNode;
  alert?: boolean;
  struck?: boolean;
  /** A change that is not in place (dismissed, undone) steps back, so the applied ones stand out. */
  quiet?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      data-change-record={tone}
      className={cn(
        "relative flex items-center gap-3 overflow-hidden rounded-xl border py-2 pr-2.5 pl-4 text-sm",
        "before:absolute before:inset-y-0 before:left-0 before:w-1",
        EDGE[tone],
        quiet ? "bg-muted/40" : "bg-card",
      )}
    >
      <div className="min-w-0 flex-1">
        <Pill tone={tone} className="gap-1">
          <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", spin && "animate-spin")} />
          {status}
        </Pill>
        <p className="mt-1 break-words">
          <span className={cn("font-medium", quiet && "text-muted-foreground", struck && "line-through")}>{title}</span>
          {who && <span className="text-muted-foreground">{` · ${who}`}</span>}
        </p>
        {note && (
          <p role={alert ? "alert" : undefined} className={cn("mt-0.5 text-xs", alert ? "text-destructive" : "text-muted-foreground")}>
            {note}
          </p>
        )}
        {more}
      </div>
      {action && <div className="shrink-0">{action}</div>}
      {children}
    </div>
  );
}
