import { type DragSample, dragOutcome, releaseVelocity } from "./drag-gesture"
import { sheetMotion } from "./drag-motion"

/** A finger has to move this far before it is a pull and not a tap. */
const SLOP_PX = 6
/** A pull that starts just after the content scrolled is the end of that scroll, not a wish to close. */
const AFTER_SCROLL_MS = 350
/** The widths at which a sheet rises from the bottom edge: the same line as Tailwind's `max-sm`. */
const PHONE = "(width < 40rem)"

const isPhone = () => typeof window !== "undefined" && (window.matchMedia?.(PHONE).matches ?? false)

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

/** One pull, from the finger coming down to letting go. A pointer or a touch owns it, never both. */
function createPull({ content, overlay, dismiss }: Attached) {
  const motion = sheetMotion(content, overlay)
  const pull = {
    samples: [] as DragSample[],
    startY: 0,
    startX: 0,
    height: 0,
    distance: 0,
    dragging: false,
    pointerId: null as number | null,
    touchId: null as number | null,
    clear: motion.clear,
    busy: () => pull.pointerId !== null || pull.touchId !== null,

    begin(x: number, y: number) {
      motion.clear()
      pull.startX = x
      pull.startY = y
      pull.distance = 0
      pull.dragging = false
      pull.height = content.getBoundingClientRect().height
      pull.samples = [{ t: performance.now(), y }]
    },

    move(y: number) {
      pull.distance = Math.max(0, y - pull.startY)
      pull.samples.push({ t: performance.now(), y })
      if (pull.samples.length > 24) pull.samples.shift()
      motion.follow(pull.distance, pull.height)
    },

    end(): "dismiss" | "stay" {
      const velocity = releaseVelocity(pull.samples, performance.now())
      const outcome = pull.dragging ? dragOutcome({ distance: pull.distance, height: pull.height, velocity }) : "stay"
      pull.dragging = false
      pull.pointerId = null
      pull.touchId = null
      return outcome
    },

    release() {
      if (pull.end() === "stay") return motion.settle(pull.distance)
      // The sheet stays where the finger left it and its own closing animation carries it the rest of the way.
      dismiss()
      // A screen may refuse to close (unsaved changes): then the sheet goes back up.
      requestAnimationFrame(() => {
        if (content.isConnected && content.getAttribute("data-state") === "open") motion.settle(pull.distance)
      })
    },

    cancel() {
      pull.dragging = false
      pull.pointerId = null
      pull.touchId = null
      motion.settle(pull.distance)
    },
  }
  return pull
}

type Pull = ReturnType<typeof createPull>

/** The handle and the header: any pointer, so a mouse on a narrow window can pull as well. */
function pointerHandlers(content: HTMLElement, pull: Pull) {
  function down(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || pull.busy() || !isPhone()) return
    const target = event.target instanceof Element ? event.target : null
    const zone = target?.closest("[data-drag-zone]")
    if (!target || !zone || !content.contains(zone) || target.closest(CONTROLS)) return
    pull.pointerId = event.pointerId
    pull.begin(event.clientX, event.clientY)
  }

  function move(event: PointerEvent) {
    if (event.pointerId !== pull.pointerId) return
    if (!pull.dragging) {
      if (event.clientY - pull.startY < SLOP_PX) return
      pull.dragging = true
      // The moves keep coming to the sheet even when the finger leaves the handle.
      content.setPointerCapture?.(event.pointerId)
    }
    event.preventDefault()
    pull.move(event.clientY)
  }

  function up(event: PointerEvent) {
    if (event.pointerId !== pull.pointerId) return
    if (content.hasPointerCapture?.(event.pointerId)) content.releasePointerCapture(event.pointerId)
    if (event.type === "pointercancel") pull.cancel()
    else pull.release()
  }

  return { down, move, up }
}

/** True for the first real move of a touch that is a pull down, and not the content's own scroll or swipe. */
function startsPull(dx: number, dy: number, event: TouchEvent): boolean {
  return dy > 0 && Math.abs(dx) <= dy && event.cancelable
}

/** The rest of the sheet, by touch only: a pull down on content that is already at its top. */
function touchHandlers(content: HTMLElement, pull: Pull) {
  let lastScroll = 0

  function start(event: TouchEvent) {
    if (event.touches.length !== 1 || pull.busy() || !isPhone()) return
    const target = event.target instanceof Element ? event.target : null
    if (!target || target.closest("[data-drag-zone]") || target.closest(BODY_OWN_GESTURE)) return
    if (performance.now() - lastScroll < AFTER_SCROLL_MS || bodyKeepsTheGesture(target, content)) return
    const touch = event.touches[0]
    pull.touchId = touch.identifier
    pull.begin(touch.clientX, touch.clientY)
  }

  /** Decides, on the first real move, whether this touch is a pull. False while it is not one (yet). */
  function becomesPull(dx: number, dy: number, event: TouchEvent): boolean {
    if (pull.dragging) return true
    if (Math.abs(dy) < 2 && Math.abs(dx) < 2) return false
    if (startsPull(dx, dy, event)) pull.dragging = true
    else pull.touchId = null
    return pull.dragging
  }

  function move(event: TouchEvent) {
    if (pull.touchId === null) return
    const touch = [...event.touches].find((each) => each.identifier === pull.touchId)
    if (!touch || event.touches.length > 1) return pull.cancel()
    if (!becomesPull(touch.clientX - pull.startX, touch.clientY - pull.startY, event)) return
    if (event.cancelable) event.preventDefault()
    pull.move(touch.clientY)
  }

  function end(event: TouchEvent) {
    if (pull.touchId === null || [...event.touches].some((each) => each.identifier === pull.touchId)) return
    if (event.type === "touchcancel") pull.cancel()
    else pull.release()
  }

  function scroll() {
    lastScroll = performance.now()
  }

  return { start, move, end, scroll }
}

/** Listens for the pull on a sheet. The function it returns stops listening and puts the sheet back. */
export function attachPull(sheet: Attached): () => void {
  const { content } = sheet
  const pull = createPull(sheet)
  const pointer = pointerHandlers(content, pull)
  const touch = touchHandlers(content, pull)
  const listening = new AbortController()
  const { signal } = listening

  content.addEventListener("pointerdown", pointer.down, { signal })
  content.addEventListener("pointermove", pointer.move, { signal })
  content.addEventListener("pointerup", pointer.up, { signal })
  content.addEventListener("pointercancel", pointer.up, { signal })
  content.addEventListener("touchstart", touch.start, { passive: true, signal })
  // Not passive: the pull has to stop the browser from treating the same move as an overscroll.
  content.addEventListener("touchmove", touch.move, { passive: false, signal })
  content.addEventListener("touchend", touch.end, { signal })
  content.addEventListener("touchcancel", touch.end, { signal })
  content.addEventListener("scroll", touch.scroll, { capture: true, passive: true, signal })

  return () => {
    pull.clear()
    listening.abort()
  }
}
