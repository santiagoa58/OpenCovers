"use client"

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Tabs as TabsPrimitive } from "radix-ui"
import * as m from "motion/react-m"
import { ActivePill } from "./active-pill"

const AT_ONCE = { duration: 0 }

// Which tab is on, and the name of the row, so the chosen trigger can draw the pill that slides between them.
const TabsState = React.createContext<{ group: string; value: string | undefined }>({ group: "", value: undefined })

function Tabs({
  className,
  orientation = "horizontal",
  value,
  defaultValue,
  onValueChange,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  const group = React.useId()
  const [own, setOwn] = React.useState(defaultValue)
  const current = value ?? own
  const state = React.useMemo(() => ({ group, value: current }), [group, current])
  return (
    <TabsState value={state}>
    <TabsPrimitive.Root
      value={current}
      onValueChange={(next) => {
        setOwn(next)
        onValueChange?.(next)
      }}
      data-slot="tabs"
      data-orientation={orientation}
      orientation={orientation}
      className={cn(
        "group/tabs flex gap-2 data-[orientation=horizontal]:flex-col",
        className
      )}
      {...props}
    />
    </TabsState>
  )
}

const tabsListVariants = cva(
  "group/tabs-list isolate inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-[orientation=horizontal]/tabs:h-9 group-data-[orientation=vertical]/tabs:h-fit group-data-[orientation=vertical]/tabs:flex-col data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: "bg-muted",
        line: "gap-1 bg-transparent",
        // Separate chips, the chosen one filled with the primary colour: a row of sections that may scroll sideways.
        pill: "justify-start gap-2 rounded-none bg-transparent p-0 group-data-[orientation=horizontal]/tabs:h-auto",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function TabsList({
  className,
  variant = "default",
  asChild,
  children,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) {
  const { value } = React.useContext(TabsState)
  return (
    <TabsPrimitive.List data-slot="tabs-list" data-variant={variant} className={cn(tabsListVariants({ variant }), className)} asChild {...props}>
      {/* Measured with the pill, and moved at once: when a tab changes what is under the row, a page that centres the
          row (sign in) moves it, and the pill slides only from tab to tab, never from where the row used to be. A row
          that brings its own element (`asChild`) keeps it. */}
      {asChild ? children : <m.div layout="position" layoutDependency={value} transition={AT_ONCE}>{children}</m.div>}
    </TabsPrimitive.List>
  )
}

// The chips of the `pill` list. Prefixed by the list's variant, so they win over the default look of the trigger.
const PILL_TRIGGER =
  "group-data-[variant=pill]/tabs-list:h-auto group-data-[variant=pill]/tabs-list:flex-none group-data-[variant=pill]/tabs-list:rounded-full group-data-[variant=pill]/tabs-list:border-border group-data-[variant=pill]/tabs-list:px-3.5 group-data-[variant=pill]/tabs-list:py-1.5 group-data-[variant=pill]/tabs-list:text-muted-foreground group-data-[variant=pill]/tabs-list:hover:bg-accent group-data-[variant=pill]/tabs-list:focus-visible:outline-none group-data-[variant=pill]/tabs-list:max-sm:min-h-11 group-data-[variant=pill]/tabs-list:data-[state=active]:border-transparent group-data-[variant=pill]/tabs-list:data-[state=active]:text-primary-foreground dark:group-data-[variant=pill]/tabs-list:data-[state=active]:text-primary-foreground"
const PILL_MARK =
  "group-data-[variant=pill]/tabs-list:rounded-full group-data-[variant=pill]/tabs-list:bg-primary group-data-[variant=pill]/tabs-list:shadow-none dark:group-data-[variant=pill]/tabs-list:border-0 dark:group-data-[variant=pill]/tabs-list:bg-primary"

// The library focuses a tab from script as it is pressed, and Chrome then draws the keyboard ring on a click. Focused
// first, as a pointer focuses, the tab keeps the ring for the keyboard.
function focusWithoutRing(event: React.MouseEvent<HTMLButtonElement>) {
  if (event.button === 0) event.currentTarget.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
}

function TabsTrigger({
  className,
  children,
  onMouseDown,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  const { group, value } = React.use(TabsState)
  return (
    <TabsPrimitive.Trigger
      onMouseDown={(event) => {
        onMouseDown?.(event)
        focusWithoutRing(event)
      }}
      data-slot="tabs-trigger"
      className={cn(
        "pill-item inline-flex h-[calc(100%-1px)] flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 py-1 text-sm font-medium whitespace-nowrap text-foreground/70 pill-ink group-data-[orientation=vertical]/tabs:w-full group-data-[orientation=vertical]/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 dark:text-muted-foreground dark:hover:text-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-[state=active]:bg-transparent dark:group-data-[variant=line]/tabs-list:data-[state=active]:border-transparent dark:group-data-[variant=line]/tabs-list:data-[state=active]:bg-transparent",
        "data-[state=active]:text-foreground dark:data-[state=active]:text-foreground",
        "after:absolute after:bg-foreground after:opacity-0 after:transition-opacity group-data-[orientation=horizontal]/tabs:after:inset-x-0 group-data-[orientation=horizontal]/tabs:after:bottom-[-5px] group-data-[orientation=horizontal]/tabs:after:h-0.5 group-data-[orientation=vertical]/tabs:after:inset-y-0 group-data-[orientation=vertical]/tabs:after:-right-1 group-data-[orientation=vertical]/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-[state=active]:after:opacity-100",
        PILL_TRIGGER,
        className
      )}
      {...props}
    >
      {props.value === value && (
        <ActivePill
          group={group}
          value={props.value}
          className={cn("-inset-px rounded-md bg-background shadow-sm group-data-[variant=line]/tabs-list:hidden dark:border dark:border-input dark:bg-input/30", PILL_MARK)}
        />
      )}
      <span className="inline-flex items-center gap-1.5">{children}</span>
    </TabsPrimitive.Trigger>
  )
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("flex-1 outline-none data-[state=active]:animate-fade", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
