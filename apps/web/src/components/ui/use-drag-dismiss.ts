import * as React from "react"
import { attachPull } from "./drag-pull"

/**
 * Wires the pull-to-close gesture to a sheet. Put `contentRef` on the sheet, `overlayRef` on the veil behind it and
 * `closeRef` on a Radix `Close` inside it (it may be hidden): the pull closes by pressing that button, so it takes
 * the path the X takes. Mark what can be grabbed with `data-drag-zone` (`DragHandle` already is).
 */
export function useDragDismiss(outerRef?: React.Ref<HTMLDivElement>, { enabled = true }: { enabled?: boolean } = {}) {
  const overlayRef = React.useRef<HTMLDivElement | null>(null)
  const closeRef = React.useRef<HTMLButtonElement | null>(null)
  const contentRef = React.useCallback(
    (content: HTMLDivElement | null) => {
      if (typeof outerRef === "function") outerRef(content)
      else if (outerRef) outerRef.current = content
      if (!content || !enabled) return
      return attachPull({ content, overlay: () => overlayRef.current, dismiss: () => closeRef.current?.click() })
    },
    [outerRef, enabled],
  )
  return { contentRef, overlayRef, closeRef }
}
