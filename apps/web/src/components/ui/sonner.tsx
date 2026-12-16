import { CircleCheckIcon, InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon } from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { useT } from "@/i18n"
import { NOTICE_MS } from "@/lib/toast"
import { useTheme } from "@/lib/theme-context";
import "./sonner.css"

/**
 * Where the notices show: top centre, on every screen size and whatever is open. The bottom of a phone holds the
 * navigation bar, the buttons of a sheet and the thumb, so a notice there took the next tap or went unseen; nothing
 * is pressed at the very top. How each kind looks is in sonner.css; how long each stays is in `lib/toast`.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const { resolvedTheme } = useTheme()
  const t = useT()
  // Below the status bar or the notch of a phone.
  const top = "calc(env(safe-area-inset-top, 0px) + 0.75rem)"

  return (
    <Sonner
      theme={resolvedTheme}
      // A dialog turns off pointer events on the page behind it; a notice must still take a tap on Undo.
      className="toaster group pointer-events-auto"
      position="top-center"
      offset={{ top }}
      mobileOffset={{ top, left: "0.75rem", right: "0.75rem" }}
      duration={NOTICE_MS}
      containerAriaLabel={t("common.notices")}
      icons={{
        success: <CircleCheckIcon aria-hidden="true" />,
        info: <InfoIcon aria-hidden="true" />,
        warning: <TriangleAlertIcon aria-hidden="true" />,
        error: <OctagonXIcon aria-hidden="true" />,
        loading: <Loader2Icon aria-hidden="true" className="animate-spin" />,
      }}
      toastOptions={{ closeButtonAriaLabel: t("common.dismissNotice") }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
          "--width": "min(26rem, calc(100vw - 1.5rem))",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
