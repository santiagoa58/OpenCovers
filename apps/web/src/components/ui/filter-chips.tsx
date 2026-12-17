import { type ComponentProps, type ReactNode, useId } from "react";
import { cn } from "cn";
import * as m from "motion/react-m";
import { Toggle } from "radix-ui";
import { ActivePill } from "./active-pill";
import { Ticker } from "./ticker";

interface FilterChip<T extends string> {
  value: T;
  label: ReactNode;
  /** How many rows the filter keeps, shown after its name. */
  count?: number;
  /** Red for a filter that gathers problems, amber for one that gathers things to do. */
  tone?: "danger" | "warning";
}

// Handlers Motion defines for itself on the row it draws.
type MotionOwned = "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd";

type Tone = NonNullable<FilterChip<string>["tone"]> | "plain";

// The chip that is on is filled by the pill that slides between chips (`ActivePill`); the chip keeps only its words.
const ON: Record<Tone, string> = {
  danger: "border-transparent text-destructive-solid-foreground",
  warning: "border-transparent text-primary-foreground",
  plain: "border-transparent text-primary-foreground",
};
const PILL: Record<Tone, string> = {
  danger: "bg-destructive-solid",
  warning: "bg-primary",
  plain: "bg-primary",
};
const OFF: Record<Tone, string> = {
  danger: "border-transparent bg-danger-soft text-destructive hover:brightness-95",
  warning: "border-transparent bg-warning-soft text-warning hover:brightness-95",
  plain: "bg-card text-foreground hover:bg-accent hover:text-accent-foreground",
};
const COUNT_OFF: Record<Tone, string> = { danger: "", warning: "", plain: "text-muted-foreground" };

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
} & Omit<ComponentProps<"fieldset">, "onChange" | "children" | MotionOwned>) {
  const group = useId();
  return (
    // `layoutScroll`: the row scrolls sideways, and the pill must know where it was scrolled to when it sets off.
    <m.fieldset layoutScroll aria-label={label} data-slot="filter-chips" className={cn("scroll-fade-x isolate flex min-w-0 gap-2 overflow-x-auto [scrollbar-width:none]", className)} {...rest}>
      {options.map((option) => (
        <Chip key={option.value} option={option} on={option.value === value} group={group} onChange={onChange} />
      ))}
    </m.fieldset>
  );
}

function Chip<T extends string>({ option, on, group, onChange }: { option: FilterChip<T>; on: boolean; group: string; onChange: (value: T) => void }) {
  const tone = option.tone ?? "plain";
  return (
    <Toggle.Root
      pressed={on}
      data-tone={tone}
      onPressedChange={() => onChange(option.value)}
      className={cn(
        "pill-item inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium whitespace-nowrap outline-none pill-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:min-h-9",
        (on ? ON : OFF)[tone],
      )}
    >
      {on && <ActivePill group={group} value={option.value} className={cn("-inset-px rounded-full", PILL[tone])} />}
      <span>{option.label}</span>
      {/* A space for the name a screen reader builds: "Seated 3", not "Seated3". */}
      {option.count !== undefined && " "}
      {option.count !== undefined && (
        <Ticker value={option.count} className={cn("tabular-nums", on ? "opacity-80" : COUNT_OFF[tone])} />
      )}
    </Toggle.Root>
  );
}
