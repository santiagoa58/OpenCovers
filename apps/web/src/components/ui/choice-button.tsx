import type { ComponentProps, ReactNode } from "react";
import { ChevronRightIcon, type LucideIcon } from "lucide-react";
import { cn } from "cn";

const LOOK = {
  // The main choices of a sheet: an icon in a disc, a title and a line saying what it does.
  card: "gap-4 rounded-2xl border bg-card p-4 max-xs:gap-3 max-2xs:p-3",
  // A choice among several of the same weight, or a row of a list that is picked from.
  row: "gap-3 rounded-lg border bg-card px-3 py-3 text-sm font-medium hover:text-accent-foreground",
  // A quieter choice under the main ones: one line, no frame, still a full-width target for the thumb.
  quiet: "min-h-12 gap-3 rounded-xl px-3 text-sm font-medium",
};

/**
 * One of a few things to do next, as a full-width button to tap: "New reservation" or "Seat walk-in now" in the "+"
 * sheet, "Walk-in" or "Reserve" on a free table, a party to seat. The whole row is the target. Give it a `title`
 * (with an `icon` and a `hint`), or children for a row with its own layout.
 */
export function ChoiceButton({
  look = "row",
  icon: Icon,
  title,
  hint,
  chevron = false,
  className,
  children,
  ...props
}: {
  look?: keyof typeof LOOK;
  icon?: LucideIcon;
  title?: ReactNode;
  /** One line under the title saying what the choice does. */
  hint?: ReactNode;
  /** An arrow at the end, for a choice that opens something. */
  chevron?: boolean;
} & Omit<ComponentProps<"button">, "title">) {
  return (
    <button
      type="button"
      data-slot="choice-button"
      className={cn(
        "flex w-full items-center text-left outline-none transition-[background-color,transform] hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50",
        LOOK[look],
        className,
      )}
      {...props}
    >
      {Icon &&
        (look === "card" ? (
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-tint max-2xs:hidden">
            <Icon className="size-5" aria-hidden="true" />
          </span>
        ) : (
          <Icon className={look === "quiet" ? "size-[1.125rem] shrink-0 text-muted-foreground" : "size-5 shrink-0 text-tint"} aria-hidden="true" />
        ))}
      {title !== undefined && (
        <span className="min-w-0 flex-1 break-words">
          <span className={cn("block", look === "card" && "font-semibold")}>{title}</span>
          {hint && <span className="block text-sm font-normal text-muted-foreground">{hint}</span>}
        </span>
      )}
      {children}
      {chevron && <ChevronRightIcon className={cn("size-4 shrink-0 text-muted-foreground", look === "card" && "max-xs:hidden")} aria-hidden="true" />}
    </button>
  );
}
