import * as React from "react"
import { cn } from "cn"

/**
 * Pulling a bottom sheet down to close it, on a phone. The sheet follows the finger; let go past a quarter of its
 * height, or with a flick, and it closes through the same door as its X, so whatever a screen does on close (ask
 * about unsaved changes, put the focus back) still happens. Let go sooner and it settles back.
 *
 * The gesture starts on the handle and the header, and anywhere else in the sheet when its content is already
 * scrolled to the top. From `sm` up a sheet is a side panel and a dialog is centred: nothing is dragged there.
 */

/** Let go past this share of the sheet's height and it closes. */
export const DISMISS_FRACTION = 0.25
/** Let go while moving down at least this fast (pixels per millisecond) and it closes however short the pull. */
export const FLICK_VELOCITY = 0.5
/** A flick still has to travel a little, so a tap with a shaky finger is not one. */
export const FLICK_MIN_DISTANCE = 12
/** Moving back up at this speed when let go: the person changed their mind, however far the sheet was pulled. */
export const RETURN_VELOCITY = -0.15
/** The speed is read over the last moments of the pull, not over all of it. */
const VELOCITY_WINDOW_MS = 100
/** A finger has to move this far before it is a pull and not a tap. */
const SLOP_PX = 6
/** A pull that starts just after the content scrolled is the end of that scroll, not a wish to close. */
const AFTER_SCROLL_MS = 350
const SETTLE_MS = 260
/** The widths at which a sheet rises from the bottom edge: the same line as Tailwind's `max-sm`. */
const PHONE = "(width < 40rem)"

export interface DragSample {
  /** When, in milliseconds. */
  t: number
  /** Where the finger was, in pixels from the top of the screen. */
  y: number
}

/** What letting go does. `distance` is how far down the sheet was pulled, `velocity` is positive downwards. */
export function dragOutcome({
  distance,
  height,
  velocity,
}: {
  distance: number
  height: number
  velocity: number
}): "dismiss" | "stay" {
  if (distance <= 0 || height <= 0) return "stay"
  if (velocity <= RETURN_VELOCITY) return "stay"
  if (velocity >= FLICK_VELOCITY && distance >= FLICK_MIN_DISTANCE) return "dismiss"
  return distance >= height * DISMISS_FRACTION ? "dismiss" : "stay"
}

/** The finger's speed when it let go at `now`, in pixels per millisecond, positive downwards. A finger that had stopped has none. */
export function releaseVelocity(samples: readonly DragSample[], now: number): number {
  const last = samples.at(-1)
  if (!last || now - last.t > VELOCITY_WINDOW_MS) return 0
  const first = samples.find((sample) => last.t - sample.t <= VELOCITY_WINDOW_MS)
  if (!first || first === last) return 0
  return (last.y - first.y) / (last.t - first.t)
}

const isPhone = () => typeof window !== "undefined" && (window.matchMedia?.(PHONE).matches ?? false)
const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false

// Things that are pressed or typed in: a press on one is never the start of a pull.
const CONTROLS = "button, a[href], input, select, textarea, label, summary, [role=button], [contenteditable=true]"
// In the body a button may start a pull (lists are made of them), but not what a finger moves or types in itself.
const BODY_OWN_GESTURE = "input, select, textarea, [contenteditable=true], [role=slider], [draggable=true], [data-no-drag-dismiss]"

/** True when the content under the finger can still scroll up, or moves vertically under a finger by itself. */
function bodyKeepsTheGesture(target: Element, content: HTMLElement): boolean {
  for (let node: Element | null = target; node; node = node === content ? null : node.parentElement) {
    const style = getComputedStyle(node)
    if (node.scrollTop > 0 && /auto|scroll/.test(style.overflowY)) return true
    // An element that turned the browser's vertical panning off (a floor plan, a slider) handles the finger itself.
    const touchAction = style.touchAction || "auto"
    if (touchAction !== "auto" && touchAction !== "manipulation" && !touchAction.includes("pan-y")) return true
  }
  return false
}

interface Attached {
  content: HTMLElement
  overlay: () => HTMLElement | null
  dismiss: () => void
}

function attach({ content, overlay, dismiss }: Attached): () => void {
  let samples: DragSample[] = []
  let startY = 0
  let startX = 0
  let height = 0
  let distance = 0
  let dragging = false
  let pointerId: number | null = null
  let touchId: number | null = null
  let lastScroll = 0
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

  function begin(x: number, y: number) {
    clear()
    startX = x
    startY = y
    distance = 0
    dragging = false
    height = content.getBoundingClientRect().height
    samples = [{ t: performance.now(), y }]
  }

  function move(y: number) {
    distance = Math.max(0, y - startY)
    samples.push({ t: performance.now(), y })
    if (samples.length > 24) samples.shift()
    // Written straight to the element: a pull must keep up with the finger, not wait for a render.
    content.style.transition = "none"
    content.style.userSelect = "none"
    content.style.translate = `0px ${distance}px`
    const veil = overlay()
    if (veil) {
      veil.style.transition = "none"
      veil.style.opacity = String(Math.max(0, 1 - distance / Math.max(height, 1)))
    }
  }

  function settle() {
    const veil = overlay()
    if (distance <= 0 || prefersReducedMotion()) return clear()
    content.style.transition = `translate ${SETTLE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
    content.style.translate = "0px 0px"
    if (veil) {
      veil.style.transition = `opacity ${SETTLE_MS}ms ease-out`
      veil.style.opacity = "1"
    }
    settleTimer = setTimeout(clear, SETTLE_MS + 40)
  }

  function release() {
    const outcome = dragging ? dragOutcome({ distance, height, velocity: releaseVelocity(samples, performance.now()) }) : "stay"
    dragging = false
    pointerId = null
    touchId = null
    if (outcome === "stay") return settle()
    // The sheet stays where the finger left it and its own closing animation carries it the rest of the way.
    dismiss()
    // A screen may refuse to close (unsaved changes): then the sheet goes back up.
    requestAnimationFrame(() => {
      if (content.isConnected && content.getAttribute("data-state") === "open") settle()
    })
  }

  function cancel() {
    dragging = false
    pointerId = null
    touchId = null
    settle()
  }

  // The handle and the header: any pointer, so a mouse on a narrow window can pull as well.
  function onPointerDown(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || pointerId !== null || touchId !== null || !isPhone()) return
    const target = event.target instanceof Element ? event.target : null
    const zone = target?.closest("[data-drag-zone]")
    if (!target || !zone || !content.contains(zone) || target.closest(CONTROLS)) return
    pointerId = event.pointerId
    begin(event.clientX, event.clientY)
  }

  function onPointerMove(event: PointerEvent) {
    if (event.pointerId !== pointerId) return
    if (!dragging) {
      if (event.clientY - startY < SLOP_PX) return
      dragging = true
      // The moves keep coming to the sheet even when the finger leaves the handle.
      content.setPointerCapture?.(event.pointerId)
    }
    event.preventDefault()
    move(event.clientY)
  }

  function onPointerUp(event: PointerEvent) {
    if (event.pointerId !== pointerId) return
    if (content.hasPointerCapture?.(event.pointerId)) content.releasePointerCapture(event.pointerId)
    if (event.type === "pointercancel") cancel()
    else release()
  }

  // The rest of the sheet, by touch only: a pull down on content that is already at its top.
  function onTouchStart(event: TouchEvent) {
    if (event.touches.length !== 1 || pointerId !== null || touchId !== null || !isPhone()) return
    const target = event.target instanceof Element ? event.target : null
    if (!target || target.closest("[data-drag-zone]") || target.closest(BODY_OWN_GESTURE)) return
    if (performance.now() - lastScroll < AFTER_SCROLL_MS || bodyKeepsTheGesture(target, content)) return
    const touch = event.touches[0]
    touchId = touch.identifier
    begin(touch.clientX, touch.clientY)
  }

  function onTouchMove(event: TouchEvent) {
    if (touchId === null) return
    const touch = [...event.touches].find((each) => each.identifier === touchId)
    if (!touch || event.touches.length > 1) return cancel()
    const dy = touch.clientY - startY
    const dx = touch.clientX - startX
    if (!dragging) {
      if (Math.abs(dy) < 2 && Math.abs(dx) < 2) return
      // The first real move decides: down is a pull, anything else is the content's own scroll or swipe.
      if (dy <= 0 || Math.abs(dx) > dy || !event.cancelable) {
        touchId = null
        return
      }
      dragging = true
    }
    if (event.cancelable) event.preventDefault()
    move(touch.clientY)
  }

  function onTouchEnd(event: TouchEvent) {
    if (touchId === null || [...event.touches].some((each) => each.identifier === touchId)) return
    if (event.type === "touchcancel") cancel()
    else release()
  }

  function onScroll() {
    lastScroll = performance.now()
  }

  content.addEventListener("pointerdown", onPointerDown)
  content.addEventListener("pointermove", onPointerMove)
  content.addEventListener("pointerup", onPointerUp)
  content.addEventListener("pointercancel", onPointerUp)
  content.addEventListener("touchstart", onTouchStart, { passive: true })
  // Not passive: the pull has to stop the browser from treating the same move as an overscroll.
  content.addEventListener("touchmove", onTouchMove, { passive: false })
  content.addEventListener("touchend", onTouchEnd)
  content.addEventListener("touchcancel", onTouchEnd)
  content.addEventListener("scroll", onScroll, { capture: true, passive: true })

  return () => {
    clear()
    content.removeEventListener("pointerdown", onPointerDown)
    content.removeEventListener("pointermove", onPointerMove)
    content.removeEventListener("pointerup", onPointerUp)
    content.removeEventListener("pointercancel", onPointerUp)
    content.removeEventListener("touchstart", onTouchStart)
    content.removeEventListener("touchmove", onTouchMove)
    content.removeEventListener("touchend", onTouchEnd)
    content.removeEventListener("touchcancel", onTouchEnd)
    content.removeEventListener("scroll", onScroll, { capture: true })
  }
}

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
      return attach({ content, overlay: () => overlayRef.current, dismiss: () => closeRef.current?.click() })
    },
    [outerRef, enabled],
  )
  return { contentRef, overlayRef, closeRef }
}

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
