"use client"

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useSyncExternalStore } from "react"
import { useTheme } from "@/lib/theme"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  const { resolvedTheme } = useTheme()
  const compact = useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia?.("(max-width: 1023px)")
      query?.addEventListener("change", onChange)
      return () => query?.removeEventListener("change", onChange)
    },
    () => window.matchMedia?.("(max-width: 1023px)").matches ?? false,
    () => false,
  )

  // A sheet or a dialog keeps its buttons at the bottom (Add table, Book table, the assistant's box). A notice that
  // landed there took the next tap, so while one is open the notices go to the top, where nothing is pressed.
  const overDialog = useSyncExternalStore(
    (onChange) => {
      const observer = new MutationObserver(onChange)
      // Every sheet and dialog is added to the end of the page and taken away when it closes.
      observer.observe(document.body, { childList: true })
      return () => observer.disconnect()
    },
    () => document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]') !== null,
    () => false,
  )
  const top = "calc(env(safe-area-inset-top, 0px) + 0.75rem)"

  return (
    <Sonner
      theme={resolvedTheme}
      className="toaster group pointer-events-auto"
      position={overDialog ? "top-center" : "bottom-right"}
      // Phones and tablets have the bottom bar: toasts sit just above it, still within reach of the thumb.
      mobileOffset={{ bottom: "5.5rem", top }}
      offset={compact ? { bottom: "5.5rem", top } : { top }}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      // Undo lives in the toast's action, so it is sized for a thumb, not as a footnote.
      toastOptions={{ classNames: { actionButton: "h-10! rounded-md! px-3.5! text-sm! font-semibold! sm:h-8!" } }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
