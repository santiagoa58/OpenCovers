import { type ReactNode, useEffect, useRef } from "react";
import { InfoIcon, OctagonXIcon, TriangleAlertIcon } from "lucide-react";
import { cn } from "cn";

export type InlineAlertTone = "error" | "warning" | "info";

// The same icons and washes as the notices (components/ui/sonner.css), so an error looks like one wherever it shows.
const TONES: Record<InlineAlertTone, { box: string; icon: string; Icon: typeof InfoIcon }> = {
  error: { box: "border-destructive/45 bg-danger-soft", icon: "text-destructive", Icon: OctagonXIcon },
  warning: { box: "border-warning/50 bg-warning-soft", icon: "text-warning", Icon: TriangleAlertIcon },
  info: { box: "border-info/40 bg-info-soft", icon: "text-info", Icon: InfoIcon },
};

/**
 * A message that stays where the person is working: what went wrong when a dialog could not save, or something to
 * know before going on. Put it next to the buttons it is about. A notice at the top of the screen leaves after a few
 * seconds and sits outside the dialog; this one stays until the next try, so it can be read and acted on.
 *
 * It is read out when it appears: at once for an error or a warning, in turn for a note.
 */
export function InlineAlert({
  tone = "error",
  title,
  action,
  reveal = false,
  id,
  className,
  children,
}: {
  tone?: InlineAlertTone;
  /** A short heading, for a message with several lines under it. */
  title?: ReactNode;
  /** What to do about it, such as a "Try again" button. */
  action?: ReactNode;
  /** Bring it into view when it appears: for the answer to a press on Save in a form long enough to scroll. */
  reveal?: boolean;
  id?: string;
  className?: string;
  children?: ReactNode;
}) {
  const { box, icon, Icon } = TONES[tone];
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reveal) ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [reveal]);
  return (
    <div
      ref={ref}
      id={id}
      role={tone === "info" ? "status" : "alert"}
      data-slot="inline-alert"
      data-tone={tone}
      // The margin keeps it clear of a form's sticky footer when it is scrolled into view.
      className={cn("flex scroll-mb-24 items-start gap-2.5 rounded-lg border px-3 py-2.5 text-sm text-foreground", box, className)}
    >
      <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", icon)} />
      <div className="min-w-0 flex-1 space-y-0.5 break-words">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? "text-muted-foreground" : "font-medium"}>{children}</div>}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}
