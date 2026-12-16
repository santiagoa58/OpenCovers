import { type ComponentProps, useId } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "cn";
import { RadioGroup } from "radix-ui";
import { ActivePill } from "./active-pill";
import { Ticker } from "./ticker";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** A second, quieter line under the label (an example of the choice). */
  hint?: string;
  icon?: LucideIcon;
  /** A number next to the label, and what it counts in words for a screen reader. Zero shows nothing. */
  count?: { value: number; label: string };
  /** The language of the label, when it is not the language of the page (a language's own name). */
  lang?: string;
}

/**
 * One of two or three choices that are all in view, side by side: light or dark, tables or guests, a table chosen
 * for you or picked by hand. It is the only control of its kind in the app: a switch drawn by hand somewhere else
 * is one more look, and one more keyboard behaviour, to keep in step.
 *
 * It is Radix's radio group, drawn as a pill: Tab reaches the chosen one, the arrow keys move the choice, and a
 * screen reader says "2 of 3". With very large text the choices stack instead of being cut.
 */
type Fill = boolean | "phone";

const GROUP_FILL: Record<string, string> = { true: "flex", phone: "inline-flex max-sm:flex", false: "inline-flex" };
const SIZE = {
  // The tap area reaches past the pill on a phone, so the row it sits in keeps its height.
  sm: "min-h-9 px-3 max-sm:after:absolute max-sm:after:inset-x-0 max-sm:after:-inset-y-1 max-sm:after:content-[''] sm:min-h-8",
  default: "min-h-11 px-4 sm:min-h-9",
};

function SegmentCount({ count, on }: { count: NonNullable<SegmentedOption<string>["count"]>; on: boolean }) {
  return (
    <span
      data-slot="segment-count"
      className={cn(
        "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums pill-ink",
        on ? "bg-primary-foreground/20 text-primary-foreground" : "bg-foreground/10 text-foreground",
      )}
    >
      <span aria-hidden="true">
        <Ticker value={count.value} />
      </span>
      <span className="sr-only">{count.label}</span>
    </span>
  );
}

function Segment<T extends string>({ option, on, tall, size, fill, group }: { option: SegmentedOption<T>; on: boolean; tall: boolean; size: "default" | "sm"; fill: Fill; group: string }) {
  const counted = option.count && option.count.value > 0 ? option.count : null;
  return (
    <RadioGroup.Item
      value={option.value}
      lang={option.lang}
      className={cn(
        "pill-item inline-flex min-w-0 items-center justify-center gap-1.5 text-center text-sm font-medium pill-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-2xs:gap-1 max-2xs:px-1",
        // Across a whole row the choices are the same width; otherwise each is as wide as its words ask for.
        fill === true ? "flex-1 basis-0" : "flex-auto",
        tall ? "rounded-[0.875rem]" : "rounded-full",
        SIZE[size],
        on ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {on && <ActivePill group={group} value={option.value} className="rounded-[inherit] bg-primary shadow-sm" />}
      {option.icon && <option.icon aria-hidden="true" className="size-4 shrink-0 max-[18rem]:hidden" />}
      <span className="py-1">
        {option.label}
        {option.hint && " "}
        {option.hint && <span className="block text-xs font-normal tabular-nums opacity-75">{option.hint}</span>}
      </span>
      {/* A space for the name a screen reader builds: "Guests 3 parties", not "Guests3 parties". */}
      {counted && " "}
      {counted && <SegmentCount count={counted} on={on} />}
    </RadioGroup.Item>
  );
}

export function SegmentedControl<T extends string>({
  label,
  labelledBy,
  value,
  onChange,
  options,
  size = "default",
  fill = false,
  className,
  ...rest
}: {
  /** The name of the group, for a screen reader. Give this or the id of a visible label. */
  label?: string;
  labelledBy?: string;
  value: T;
  onChange: (value: T) => void;
  options: SegmentedOption<T>[];
  /** The small one sits in a heading row. It is drawn lower, and still takes a tap 44 px tall on a phone. */
  size?: "default" | "sm";
  /** Take the whole row: always, with every choice the same width, or on a phone only. Otherwise it is as wide as its words. */
  fill?: boolean | "phone";
} & Omit<ComponentProps<"div">, "onChange" | "role" | "children" | "dir" | "defaultValue">) {
  // Two lines do not sit well in a pill, so choices with a hint get the softer corners of a tile.
  const tall = options.some((option) => option.hint);
  const group = useId();
  const choose = (next: string) => {
    const option = options.find((each) => each.value === next);
    if (option) onChange(option.value);
  };

  return (
    <RadioGroup.Root
      aria-label={label}
      aria-labelledby={labelledBy}
      data-slot="segmented-control"
      value={value}
      onValueChange={choose}
      className={cn("isolate max-w-full border bg-muted/60 p-0.5 max-2xs:flex-col max-2xs:rounded-2xl", GROUP_FILL[String(fill)], tall ? "rounded-2xl" : "rounded-full", className)}
      {...rest}
    >
      {options.map((option) => (
        <Segment key={option.value} option={option} on={option.value === value} tall={tall} size={size} fill={fill} group={group} />
      ))}
    </RadioGroup.Root>
  );
}
