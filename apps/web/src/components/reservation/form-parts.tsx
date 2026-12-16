import type { ReactNode } from "react";
import { CircleAlertIcon, TriangleAlertIcon, UsersIcon } from "lucide-react";
import { cn } from "cn";
import { useT } from "@/i18n";

/**
 * How many people a table seats: an icon and the number, read out as "4 seats". A bare number next to a table's
 * name reads as part of the name ("Bar 1 2"), so a seat count is never shown without the icon.
 */
export function Seats({ count, className }: { count: number; className?: string }) {
  const t = useT();
  return (
    <span data-slot="seats" className={cn("inline-flex shrink-0 items-center gap-1 tabular-nums", className)}>
      <UsersIcon aria-hidden="true" className="size-3.5" />
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{t("common.seats", { count })}</span>
    </span>
  );
}

/** One step of a form ("When", "Table", "Guest"): a heading, an optional word on its right, and its fields. */
export function FormSection({
  title,
  titleId,
  aside,
  children,
  className,
}: {
  title: string;
  titleId?: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-3 border-t pt-4 first:border-t-0 first:pt-0", className)}>
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3 id={titleId} className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/**
 * The buttons of a long form, kept in reach: the footer stays at the bottom edge of the dialog while its fields
 * scroll behind it. It undoes the dialog's own padding so it reaches the edges. Put the main button last: on a
 * phone it takes the width that is left, next to the thumb.
 */
export function StickyFooter({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      data-slot="sticky-footer"
      className={cn(
        // A sticky box stops at the scroller's padding, so it is pushed down by exactly that padding to sit on the edge.
        "sticky -bottom-6 z-10 -mx-6 -mb-6 flex gap-2 border-t bg-background px-6 py-3 sm:justify-end",
        "max-sm:bottom-[calc(-1*max(1.5rem,env(safe-area-inset-bottom)))] max-sm:-mb-[max(1.5rem,env(safe-area-inset-bottom))] max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:[&>button:last-child]:flex-1",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A message that belongs to one field: red for something to fix, amber for something to know. */
export function FieldMessage({ tone = "error", children, id }: { tone?: "error" | "warning"; children: ReactNode; id?: string }) {
  return (
    <p id={id} role="alert" className={cn("text-sm font-medium", tone === "error" ? "text-destructive" : "text-warning")}>
      {children}
    </p>
  );
}

/**
 * A message about the whole form, shown inside it right above its buttons: what stopped it (a booking the engine
 * refused, a step still missing), in plain words, and the way out as a button. Red for something that did not
 * happen, amber for something to know before going on. It stays until the person changes something.
 */
export function FormAlert({
  tone = "error",
  title,
  children,
  action,
  className,
}: {
  tone?: "error" | "warning";
  title: string;
  /** The reason, in a sentence or two. */
  children?: ReactNode;
  /** The way out: one or two buttons. */
  action?: ReactNode;
  className?: string;
}) {
  const Icon = tone === "error" ? CircleAlertIcon : TriangleAlertIcon;
  return (
    <div
      role="alert"
      data-slot="form-alert"
      data-tone={tone}
      className={cn(
        "flex scroll-mb-24 gap-3 rounded-xl border px-3.5 py-3 text-sm",
        tone === "error" ? "border-destructive/40 bg-danger-soft" : "border-warning/40 bg-warning-soft",
        className,
      )}
    >
      <Icon aria-hidden="true" className={cn("mt-0.5 size-5 shrink-0", tone === "error" ? "text-destructive" : "text-warning")} />
      <div className="min-w-0 flex-1">
        <p className={cn("font-semibold break-words", tone === "error" ? "text-destructive" : "text-warning")}>{title}</p>
        {children && <div className="mt-0.5 break-words">{children}</div>}
        {action && <div className="mt-2.5 flex flex-wrap gap-2">{action}</div>}
      </div>
    </div>
  );
}
