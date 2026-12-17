import type { ComponentProps, ReactNode } from "react";
import { cn } from "cn";

interface FilterChip<T extends string> {
  value: T;
  label: ReactNode;
  /** How many rows the filter keeps, shown after its name. */
  count?: number;
  /** Red for a filter that gathers problems, amber for one that gathers things to do. */
  tone?: "danger" | "warning";
}

/**
 * A row of filters over one list, each with its count: every area of the floor, every state of the day's bookings.
 * One is on at a time and the list narrows to it. Unlike `SegmentedControl` there can be many, so the row scrolls
 * sideways on a phone instead of squeezing them; the caller's `className` says how it sits in its place.
 *
 * `onChange` is called with the chip that was tapped, also when it is already on: the caller decides whether a
 * second tap goes back to everything.
 */
export function FilterChips<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
  ...rest
}: {
  /** The name of the group, for a screen reader. */
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: FilterChip<T>[];
} & Omit<ComponentProps<"fieldset">, "onChange" | "children">) {
  return (
    <fieldset aria-label={label} data-slot="filter-chips" className={cn("flex min-w-0 gap-2 overflow-x-auto [scrollbar-width:none]", className)} {...rest}>
      {options.map((option) => {
        const on = option.value === value;
        const danger = option.tone === "danger";
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(option.value)}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap outline-none transition-[background-color,color,border-color,transform] duration-200 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95 sm:min-h-9",
              on
                ? danger
                  ? "border-destructive-solid bg-destructive-solid text-white"
                  : "border-primary bg-primary text-primary-foreground"
                : danger
                  ? "border-transparent bg-danger-soft text-destructive hover:brightness-95"
                  : option.tone === "warning"
                    ? "border-transparent bg-warning-soft text-warning hover:brightness-95"
                    : "bg-card text-foreground hover:bg-accent hover:text-accent-foreground",
            )}
          >
            <span>{option.label}</span>
            {/* A space for the name a screen reader builds: "Seated 3", not "Seated3". */}
            {option.count !== undefined && " "}
            {option.count !== undefined && (
              <span className={cn("tabular-nums", on ? "opacity-80" : option.tone ? "" : "text-muted-foreground")}>{option.count}</span>
            )}
          </button>
        );
      })}
    </fieldset>
  );
}
