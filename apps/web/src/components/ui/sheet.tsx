import type * as React from "react";
import { cn } from "cn";
import { XIcon } from "lucide-react";
import { Dialog as SheetPrimitive } from "radix-ui";
import { DragHandle } from "@/components/ui/drag-handle";
import { SWIPE_CONTENT_CLASS, SWIPE_OVERLAY_CLASS } from "@/components/ui/drag-motion";
import { useDragDismiss } from "@/components/ui/use-drag-dismiss";
import { t } from "@/i18n";

/** A panel that slides in from the right edge: the detail of one thing, with the screen behind it still in view. */
function Sheet(props: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

function SheetContent({
  className,
  children,
  ref,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content>) {
  const drag = useDragDismiss(ref);
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay
        ref={drag.overlayRef}
        data-slot="sheet-overlay"
        className={cn("fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] dark:bg-black/60 fade-in-0 fade-out-0 data-[state=open]:animate-in data-[state=open]:duration-gentle data-[state=open]:ease-enter data-[state=closed]:animate-out data-[state=closed]:duration-base data-[state=closed]:ease-exit", SWIPE_OVERLAY_CLASS)}
      />
      <SheetPrimitive.Content
        ref={drag.contentRef}
        data-slot="sheet-content"
        className={cn(
          // A sheet rising from the bottom on a phone, within reach of the thumb; a panel on the right from `sm` up.
          "fixed z-50 flex w-full flex-col bg-background shadow-2xl outline-none duration-sheet ease-sheet data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:duration-base data-[state=closed]:ease-exit motion-reduce:fade-in-0 motion-reduce:fade-out-0",
          "max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-(--sheet-max-height) max-sm:rounded-t-3xl max-sm:border-t max-sm:data-[state=closed]:slide-out-to-bottom max-sm:data-[state=open]:slide-in-from-bottom",
          "sm:inset-y-0 sm:right-0 sm:max-w-md sm:border-l sm:data-[state=closed]:slide-out-to-right sm:data-[state=open]:slide-in-from-right",
          SWIPE_CONTENT_CLASS,
          className,
        )}
        {...props}
        onInteractOutside={(event) => {
          // A toast is outside the panel, and its Undo must not close what is being worked on.
          if (event.target instanceof Element && event.target.closest("[data-sonner-toaster]")) event.preventDefault();
          props.onInteractOutside?.(event);
        }}
      >
        <DragHandle />
        {children}
        {/* The pull closes the sheet by pressing this, so it closes exactly as the X does. */}
        <SheetPrimitive.Close ref={drag.closeRef} hidden tabIndex={-1} />
        <SheetPrimitive.Close
          data-slot="sheet-close"
          className="absolute top-4 right-4 rounded-md p-2 text-muted-foreground max-sm:top-2.5 max-sm:right-2.5 max-sm:p-3.5 transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&_svg]:size-4"
        >
          <XIcon />
          <span className="sr-only">{t("common.close")}</span>
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  // On a phone the header is part of what a thumb can grab to pull the sheet down.
  return <div data-slot="sheet-header" data-drag-zone="" className={cn("space-y-1.5 border-b px-5 py-4 pr-14 max-sm:touch-none max-sm:pt-2", className)} {...props} />;
}

function SheetBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="sheet-body" className={cn("flex-1 space-y-6 overflow-y-auto overscroll-contain px-5 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]", className)} {...props} />;
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return <SheetPrimitive.Title data-slot="sheet-title" className={cn("font-display text-2xl leading-tight", className)} {...props} />;
}

function SheetDescription({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return <SheetPrimitive.Description data-slot="sheet-description" className={cn("text-sm text-muted-foreground", className)} {...props} />;
}

export { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle };
