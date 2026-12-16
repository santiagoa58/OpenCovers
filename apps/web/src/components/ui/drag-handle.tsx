import { cn } from "cn"

/**
 * The little bar at the top of a bottom sheet, with room around it for a thumb. It is decoration to a screen
 * reader: the X closes the sheet by name. Hidden from `sm` up, where nothing is pulled.
 */
export function DragHandle({ className }: { className?: string }) {
  return (
    <div
      data-drag-zone=""
      aria-hidden="true"
      className={cn("flex h-5 shrink-0 cursor-grab touch-none justify-center pt-2 active:cursor-grabbing sm:hidden", className)}
    >
      <span className="h-1.5 w-11 rounded-full bg-muted-foreground/35" />
    </div>
  )
}
