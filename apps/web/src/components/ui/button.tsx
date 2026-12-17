import type * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { LoaderCircleIcon } from "lucide-react"
import { Slot } from "radix-ui"

// A button that is turned off only for a moment (the others in a list while one of them is at work) does not flash
// grey: it takes on the look after a short pause, and loses it at once. It stops taking taps at once.
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap press max-xs:shrink max-xs:text-center max-xs:whitespace-normal outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 disabled:delay-(--transition-duration-quick) aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive:
          "bg-destructive-solid text-destructive-solid-foreground hover:bg-destructive-solid/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40",
        outline:
          "border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost:
          "hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
        link: "text-tint underline-offset-4 hover:underline",
      },
      size: {
        default: "h-11 sm:h-9 px-4 py-2 has-[>svg,>[data-idle]>svg]:px-3 max-xs:h-auto max-xs:min-h-11",
        xs: "h-6 gap-1 rounded-md px-2 text-xs has-[>svg,>[data-idle]>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-10 sm:h-8 gap-1.5 rounded-md px-3 has-[>svg,>[data-idle]>svg]:px-2.5 max-xs:h-auto max-xs:min-h-10 max-xs:py-1.5",
        lg: "h-10 rounded-md px-6 has-[>svg,>[data-idle]>svg]:px-4 max-xs:h-auto max-xs:min-h-10 max-xs:py-2",
        icon: "size-11 sm:size-9",
        "icon-xs": "size-6 rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

// While a button works, what it said stays where it is, unseen, so the button and what stands beside it keep their size.
// A spinner sits over it, and `pendingLabel` ("Saving…") is what a screen reader hears in its place.
function PendingContent({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <>
      <span data-idle className="invisible contents" aria-hidden={label ? true : undefined}>
        {children}
      </span>
      <span aria-hidden="true" className="absolute inset-0 flex animate-fade items-center justify-center">
        <LoaderCircleIcon className="animate-spin" />
      </span>
      {label ? <span className="sr-only">{label}</span> : null}
    </>
  )
}

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  pending = false,
  pendingLabel,
  disabled,
  children,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    /** The request this button sends is under way: it keeps its box, shows a spinner and takes no taps. */
    pending?: boolean
    /** What a screen reader hears while it is pending, in place of the button's own text. */
    pendingLabel?: string
  }) {
  const Comp = asChild ? Slot.Root : "button"
  const working = pending && !asChild

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      aria-busy={pending || undefined}
      disabled={disabled || pending}
      className={cn(buttonVariants({ variant, size, className: cn(working && "relative disabled:opacity-100", className) }))}
      {...props}
    >
      {working ? <PendingContent label={pendingLabel}>{children}</PendingContent> : children}
    </Comp>
  )
}

export { Button }
