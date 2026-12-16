"use client"

import * as React from "react"
import { t } from "@/i18n"
import { cn } from "cn"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { Button } from "@/components/ui/button"
import { DragHandle } from "@/components/ui/drag-handle"
import { SWIPE_CONTENT_CLASS, SWIPE_OVERLAY_CLASS } from "@/components/ui/drag-motion"
import { useDragDismiss } from "@/components/ui/use-drag-dismiss"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/50 dark:bg-black/70 fade-in-0 fade-out-0 data-[state=open]:animate-in data-[state=open]:duration-gentle data-[state=open]:ease-enter data-[state=closed]:animate-out data-[state=closed]:duration-base data-[state=closed]:ease-exit",
        className
      )}
      {...props}
    />
  )
}

// A dialog opened from a menu item has that item as the active element, and the item is gone by
// the time the dialog closes; the menu's trigger is where the keyboard user was.
function focusReturnTarget(): HTMLElement | null {
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || active === document.body) return null
  const menu = active.closest('[role="menu"]')
  const triggerId = menu?.getAttribute("aria-labelledby")
  const trigger = triggerId ? document.getElementById(triggerId) : null
  return trigger ?? active
}

// Mounts with the open dialog, before it takes focus, so it sees where the focus was.
function RememberFocus({ into }: { into: React.RefObject<HTMLElement | null> }) {
  React.useLayoutEffect(() => {
    into.current = focusReturnTarget()
  }, [into])
  return null
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  onCloseAutoFocus,
  ref,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
}) {
  // On a phone a dialog is a bottom sheet like any other: it has the handle and can be pulled down to close.
  // A dialog without the X decides for itself how it closes (it asks first), so it has no handle either.
  const drag = useDragDismiss(ref, { enabled: showCloseButton })
  // Dialogs are controlled and have no DialogTrigger, so Radix has nowhere to return focus to.
  const returnTo = React.useRef<HTMLElement | null>(null)
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay ref={drag.overlayRef} className={SWIPE_OVERLAY_CLASS} />
      <DialogPrimitive.Content
        ref={drag.contentRef}
        data-slot="dialog-content"
        className={cn(
          "fixed z-50 grid w-full grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto overscroll-contain border bg-background p-6 shadow-lg outline-none data-[state=open]:animate-in data-[state=open]:ease-enter data-[state=closed]:animate-out data-[state=closed]:ease-exit motion-reduce:fade-in-0 motion-reduce:fade-out-0",
          // On a phone a dialog rises from the bottom edge, where the thumb is; from `sm` up it is centred.
          "max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-(--sheet-max-height) max-sm:rounded-t-3xl max-sm:border-x-0 max-sm:border-b-0 max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom))] max-sm:duration-sheet max-sm:data-[state=open]:ease-sheet max-sm:data-[state=closed]:duration-base max-sm:data-[state=closed]:slide-out-to-bottom max-sm:data-[state=open]:slide-in-from-bottom",
          "sm:top-[50%] sm:left-[50%] sm:max-h-[calc(100dvh-2rem)] sm:max-w-lg sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-xl sm:duration-gentle sm:fade-in-0 sm:fade-out-0 sm:zoom-in-96 sm:zoom-out-96 sm:data-[state=closed]:duration-quick",
          SWIPE_CONTENT_CLASS,
          className
        )}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event)
          if (event.defaultPrevented) return
          const target = returnTo.current
          if (target?.isConnected) {
            event.preventDefault()
            target.focus()
          }
        }}
        {...props}
        onInteractOutside={(event) => {
          // A toast is outside the dialog, and its Undo must not close what is being worked on.
          if (event.target instanceof Element && event.target.closest("[data-sonner-toaster]")) event.preventDefault()
          props.onInteractOutside?.(event)
        }}
      >
        <RememberFocus into={returnTo} />
        {showCloseButton && <DragHandle className="absolute inset-x-0 top-0 h-6" />}
        {children}
        {/* The pull closes the dialog by pressing this, so it closes exactly as the X does. */}
        {showCloseButton && <DialogPrimitive.Close ref={drag.closeRef} hidden tabIndex={-1} />}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            className="absolute top-3 right-3 rounded-xs p-1.5 opacity-70 max-sm:top-1 max-sm:right-1 max-sm:p-3.5 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">{t("common.close")}</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      // On a phone the header is part of what a thumb can grab to pull the dialog down.
      data-drag-zone=""
      className={cn("flex flex-col gap-2 text-left max-sm:touch-none", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">{t("common.close")}</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("font-display text-xl leading-tight", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
