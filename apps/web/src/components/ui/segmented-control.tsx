import { useRef, type ComponentProps, type KeyboardEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "cn";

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
 * It is a group of radios. Tab reaches the chosen one, the arrow keys move the choice, and a screen reader says
 * "2 of 3". With very large text the choices stack instead of being cut.
 */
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
} & Omit<ComponentProps<"div">, "onChange" | "role" | "children">) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  // Two lines do not sit well in a pill, so choices with a hint get the softer corners of a tile.
  const tall = options.some((option) => option.hint);
  const chosen = options.findIndex((option) => option.value === value);

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const last = options.length - 1;
    const next =
      event.key === "ArrowRight" || event.key === "ArrowDown" ? (index === last ? 0 : index + 1)
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index === 0 ? last : index - 1)
      : event.key === "Home" ? 0
      : event.key === "End" ? last
      : null;
    if (next === null) return;
    event.preventDefault();
    onChange(options[next].value);
    buttons.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-labelledby={labelledBy}
      data-slot="segmented-control"
      className={cn(
        "max-w-full border bg-muted/60 p-0.5 max-2xs:flex-col max-2xs:rounded-2xl",
        fill === true ? "flex" : fill === "phone" ? "inline-flex max-sm:flex" : "inline-flex",
        tall ? "rounded-2xl" : "rounded-full",
        className,
      )}
      {...rest}
    >
      {options.map((option, index) => {
        const on = index === chosen;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a button with the radio role is one tap target that holds an icon, two lines and a count; a native radio cannot be drawn this way.
          <button
            key={option.value}
            ref={(el) => {
              buttons.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            // One stop for Tab, on the chosen one; the arrows move inside the group.
            tabIndex={on || (chosen === -1 && index === 0) ? 0 : -1}
            lang={option.lang}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              "relative inline-flex min-w-0 items-center justify-center gap-1.5 text-center text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-2xs:gap-1 max-2xs:px-1",
              // Across a whole row the choices are the same width; otherwise each is as wide as its words ask for.
              fill === true ? "flex-1 basis-0" : "flex-auto",
              tall ? "rounded-[0.875rem]" : "rounded-full",
              size === "sm"
                ? // The tap area reaches past the pill on a phone, so the row it sits in keeps its height.
                  "min-h-9 px-3 max-sm:after:absolute max-sm:after:inset-x-0 max-sm:after:-inset-y-1 max-sm:after:content-[''] sm:min-h-8"
                : "min-h-11 px-4 sm:min-h-9",
              on ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.icon && <option.icon aria-hidden="true" className="size-4 shrink-0 max-[18rem]:hidden" />}
            <span className="py-1">
              {option.label}
              {option.hint && " "}
              {option.hint && <span className="block text-xs font-normal tabular-nums opacity-75">{option.hint}</span>}
            </span>
            {/* A space for the name a screen reader builds: "Guests 3 parties", not "Guests3 parties". */}
            {option.count && option.count.value > 0 && " "}
            {option.count && option.count.value > 0 && (
              <span
                data-slot="segment-count"
                className={cn(
                  "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-semibold tabular-nums",
                  on ? "bg-primary-foreground/20 text-primary-foreground" : "bg-foreground/10 text-foreground",
                )}
              >
                <span aria-hidden="true">{option.count.value}</span>
                <span className="sr-only">{option.count.label}</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
