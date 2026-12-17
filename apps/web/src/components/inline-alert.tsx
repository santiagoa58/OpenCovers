import { type ReactNode, useEffect, useRef } from "react";
import { InfoIcon, OctagonXIcon, TriangleAlertIcon } from "lucide-react";
import { cn } from "cn";

type InlineAlertTone = "error" | "warning" | "info";

// The same icons and washes as the notices (components/ui/sonner.css), so an error looks like one wherever it shows.
const TONES: Record<InlineAlertTone, { box: string; ink: string; Icon: typeof InfoIcon }> = {
  error: { box: "border-destructive/45 bg-danger-soft", ink: "text-destructive", Icon: OctagonXIcon },
  warning: { box: "border-warning/50 bg-warning-soft", ink: "text-warning", Icon: TriangleAlertIcon },
  info: { box: "border-info/40 bg-info-soft", ink: "text-info", Icon: InfoIcon },
};

// An error or a warning is read out at once; a note waits its turn.
const ROLES: Record<InlineAlertTone, "alert" | "status"> = { error: "alert", warning: "alert", info: "status" };

/**
 * A message that stays where the person is working: what went wrong when a dialog could not save, what stopped a
 * booking, or something to know before going on. Put it next to the buttons it is about. A notice at the top of the
 * screen leaves after a few seconds and sits outside the dialog; this one stays until the next try, so it can be read
 * and acted on. It is the only box of its kind: a message drawn by hand elsewhere is one more look to keep in step.
 *
 * It is read out when it appears: at once for an error or a warning, in turn for a note. `quiet` is for a message
 * that is part of the page from the start and answers nothing the person just did, so it is not read out over them.
 */
export function InlineAlert({
  tone = "error",
  title,
  action,
  reveal = false,
  quiet = false,
  id,
  className,
  children,
  ...rest
}: {
  tone?: InlineAlertTone;
  /** A short heading in the color of the tone, with the reason under it. */
  title?: ReactNode;
  /** The ways out, as one or two buttons under the text: "Try again", "Pick another table". */
  action?: ReactNode;
  /**
   * Bring it into view when it appears: for the answer to a press on Save in a form long enough to scroll. Give the
   * failure itself instead of `true` and it comes into view again each time a new one arrives.
   */
  reveal?: unknown;
  quiet?: boolean;
  id?: string;
  className?: string;
  children?: ReactNode;
  "data-testid"?: string;
}) {
  const { box, ink, Icon } = TONES[tone];
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!reveal) return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    ref.current?.scrollIntoView?.({ block: "nearest", behavior: calm ? "auto" : "smooth" });
  }, [reveal]);
  return (
    <div
      ref={ref}
      id={id}
      role={quiet ? undefined : ROLES[tone]}
      data-slot="inline-alert"
      data-tone={tone}
      // The margin keeps it clear of a form's sticky footer when it is scrolled into view.
      // A message that answers what was just done arrives; one that is part of the page from the start is just there.
      className={cn("flex scroll-mb-24 items-start gap-3 rounded-xl border px-3.5 py-3 text-sm text-foreground", !quiet && "animate-reveal", box, className)}
      {...rest}
    >
      <Icon aria-hidden="true" className={cn("size-5 shrink-0", ink)} />
      <div className="min-w-0 flex-1 break-words">
        {title && <p className={cn("font-semibold", ink)}>{title}</p>}
        {children && <div className={title ? "mt-0.5" : "font-medium"}>{children}</div>}
        {action && <div className="mt-2.5 flex flex-wrap gap-2">{action}</div>}
      </div>
    </div>
  );
}
