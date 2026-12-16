const SETTLE_MS = 260

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false

/** How the sheet and the veil behind it are drawn during a pull: written straight to the elements, so they keep up with the finger. */
export function sheetMotion(content: HTMLElement, overlay: () => HTMLElement | null) {
  let settleTimer: ReturnType<typeof setTimeout> | null = null

  function clear() {
    if (settleTimer) clearTimeout(settleTimer)
    settleTimer = null
    for (const el of [content, overlay()]) {
      if (!el) continue
      el.style.removeProperty("translate")
      el.style.removeProperty("transition")
      el.style.removeProperty("opacity")
      el.style.removeProperty("user-select")
    }
  }

  /** The sheet is `distance` pixels below its place, and the veil fades as it goes. */
  function follow(distance: number, height: number) {
    content.style.transition = "none"
    content.style.userSelect = "none"
    content.style.translate = `0px ${distance}px`
    const veil = overlay()
    if (!veil) return
    veil.style.transition = "none"
    veil.style.opacity = String(Math.max(0, 1 - distance / Math.max(height, 1)))
  }

  /** Back up to its place from `distance` pixels down. */
  function settle(distance: number) {
    if (distance <= 0 || prefersReducedMotion()) return clear()
    content.style.transition = `translate ${SETTLE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
    content.style.translate = "0px 0px"
    const veil = overlay()
    if (veil) {
      veil.style.transition = `opacity ${SETTLE_MS}ms ease-out`
      veil.style.opacity = "1"
    }
    settleTimer = setTimeout(clear, SETTLE_MS + 40)
  }

  return { clear, follow, settle }
}
