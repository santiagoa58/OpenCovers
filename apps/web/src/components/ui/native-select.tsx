import type * as React from "react"
import { cn } from "cn"
import { ChevronDownIcon } from "lucide-react"

type NativeSelectSize = "default" | "sm"
type NativeSelectVariant = "outline" | "bare"

const BOX: Record<NativeSelectVariant, { field: string; select: string }> = {
  // The same box as `Input` and the Radix `SelectTrigger`, so a row of fields lines up whatever each one is.
  outline: {
    field: "has-[select:disabled]:opacity-50",
    select:
      "rounded-md border border-input bg-transparent shadow-xs transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:bg-input/30 dark:aria-invalid:ring-destructive/40",
  },
  // For a select inside a box its parent draws (the parts of a time): it fills that box, and the parent shows the focus and the disabled state.
  bare: { field: "self-stretch", select: "h-full rounded-[inherit] bg-transparent" },
}

const HEIGHT: Record<NativeSelectSize, string> = { default: "h-11 sm:h-9", sm: "h-10 sm:h-8" }

// 16px on a phone, like `Input`: a smaller field makes iOS zoom the page when it is focused.
const SIZE: Record<NativeSelectSize, { select: string; leading: string; leadingIcon: string; icon: string }> = {
  default: { select: "pr-9 pl-3 text-base md:text-sm", leading: "pl-9", leadingIcon: "left-3", icon: "right-3 size-4" },
  sm: { select: "pr-7 pl-2.5 text-base md:text-sm", leading: "pl-8", leadingIcon: "left-2.5", icon: "right-2 size-3.5" },
}

/**
 * The browser's own select, drawn like the other fields. The browser draws its arrow flush against the border, so
 * the arrow is ours: it has a zone of its own on the right that the chosen text never runs under. The list that
 * opens is still the system's (the wheel on a phone), coloured by `color-scheme` and the option rule in index.css.
 *
 * `className` places the field (width, flex, weight); the select fills it.
 */
function NativeSelect({
  className,
  size = "default",
  variant = "outline",
  leading,
  children,
  ...props
}: Omit<React.ComponentProps<"select">, "size"> & {
  size?: NativeSelectSize
  variant?: NativeSelectVariant
  /** An icon drawn inside the field, before the value. A tap on it opens the list like the rest of the field. */
  leading?: React.ReactNode
}) {
  return (
    <span
      data-slot="native-select"
      data-size={size}
      className={cn(
        "relative inline-flex w-full min-w-0 items-center",
        BOX[variant].field,
        className,
      )}
    >
      {leading && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute flex text-muted-foreground [&_svg:not([class*='size-'])]:size-4",
            SIZE[size].leadingIcon,
          )}
        >
          {leading}
        </span>
      )}
      <select
        data-slot="native-select-control"
        className={cn(
          "w-full min-w-0 cursor-pointer appearance-none truncate outline-none disabled:cursor-not-allowed",
          variant === "outline" && HEIGHT[size],
          BOX[variant].select,
          SIZE[size].select,
          leading && SIZE[size].leading,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDownIcon
        aria-hidden="true"
        className={cn("pointer-events-none absolute text-muted-foreground opacity-70", SIZE[size].icon)}
      />
    </span>
  )
}

export { NativeSelect }
