import { type DragSample, dragOutcome, releaseStrength, releaseVelocity, touchIntent } from "./drag-gesture"
import { sheetMotion } from "./drag-motion"

/** A finger has to move this far before it is a pull and not a tap. */
const SLOP_PX = 6
/** A pull that starts just after the content scrolled is the end of that scroll, not a wish to close. */
const AFTER_SCROLL_MS = 350
/** The widths at which a sheet rises from the bottom edge: the same line as Tailwind's `max-sm`. */
const PHONE = "(width < 40rem)"

/** What the pull reads from the page. Tests hand in their own, so no layout engine or real clock is needed. */
export interface DragEnv {
  /** Milliseconds, from any fixed point. */
  now: () => number
  /** True while sheets rise from the bottom edge. */
  isPhone: () => boolean
  /** The sheet's height in pixels. */
  height: (content: HTMLElement) => number
  /** Calls `change` when the screen crosses the phone width (a turned phone, a resized window); returns how to stop. */
  watchScreen: (change: () => void) => () => void
}

const phoneQuery = () => (typeof window === "undefined" ? undefined : window.matchMedia?.(PHONE))

export const browserEnv: DragEnv = {
  now: () => performance.now(),
  isPhone: () => phoneQuery()?.matches ?? false,
  height: (content) => content.getBoundingClientRect().height,
  watchScreen(change) {
    const query = phoneQuery()
    query?.addEventListener?.("change", change)
    return () => query?.removeEventListener?.("change", change)
  },
}

// Things that are pressed or typed in, and what a screen marked as its own: a press on one never starts a pull.
const CONTROLS =
  "button, a[href], input, select, textarea, label, summary, [role=button], [contenteditable=true], [data-no-drag-dismiss]"
// In the body a button may start a pull (lists are made of them), but not what a finger moves or types in itself.
const BODY_OWN_GESTURE = "input, select, textarea, [contenteditable=true], [role=slider], [draggable=true], [data-no-drag-dismiss]"

const scrollsY = (style: CSSStyleDeclaration) => /auto|scroll/.test(style.overflowY)

/** True when the content under the finger can still scroll up, or moves vertically under a finger by itself. */
function bodyKeepsTheGesture(target: Element, content: HTMLElement): boolean {
  for (let node: Element | null = target; node; node = node === content ? null : node.parentElement) {
    const style = getComputedStyle(node)
    if (node.scrollTop > 0 && scrollsY(style)) return true
    // An element that turned the browser's vertical panning off (a floor plan, a slider) handles the finger itself.
    const touchAction = style.touchAction || "auto"
    if (touchAction !== "auto" && touchAction !== "manipulation" && !touchAction.includes("pan-y")) return true
  }
  return false
}

/** True when the finger is on something that scrolls sideways, so a sideways move is that scroll's. */
function overSidewaysScroller(target: Element, content: HTMLElement): boolean {
  for (let node: Element | null = target; node; node = node === content ? null : node.parentElement) {
    if (node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true
  }
  return false
}

/**
 * True when text in the sheet is selected: the finger is then moving a selection handle, not the sheet. After Base
 * UI's Drawer and Vaul, which both leave a selection alone.
 */
function selectingIn(content: HTMLElement): boolean {
  const active = content.ownerDocument.activeElement
  if ((active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) && content.contains(active)) {
    const { selectionStart, selectionEnd } = active
    if (selectionStart !== null && selectionEnd !== null && selectionStart < selectionEnd) return true
  }
  const selection = content.ownerDocument.getSelection?.()
  if (!selection || selection.isCollapsed) return false
  return content.contains(selection.anchorNode) || content.contains(selection.focusNode)
}

interface Attached {
  content: HTMLElement
  overlay: () => HTMLElement | null
  dismiss: () => void
}

type Motion = ReturnType<typeof sheetMotion>

/** The sheet closes from where the finger left it, the way its X closes it. */
function letGoToClose({ content, motion, dismiss }: { content: HTMLElement; motion: Motion; dismiss: () => void }, distance: number, strength: number) {
  motion.dismiss(strength)
  dismiss()
  // A screen may refuse to close (unsaved changes): then the sheet goes back up.
  requestAnimationFrame(() => {
    if (content.isConnected && content.getAttribute("data-state") === "open") motion.settle(distance)
  })
}

/** One pull, from the finger coming down to letting go. A pointer or a touch owns it, never both. */
function createPull({ content, overlay, dismiss }: Attached, env: DragEnv) {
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
    busy: () => pull.pointerId !== null || pull.touchId !== null,

    begin(x: number, y: number) {
      pull.startX = x
      pull.startY = y
      pull.distance = 0
      pull.dragging = false
      pull.height = env.height(content)
      pull.samples = [{ t: env.now(), y }]
    },

    /** The finger has moved far enough to be a pull. The sheet follows from here, so it does not jump by the slop. */
    startDragging(y: number) {
      pull.dragging = true
      pull.startY = y
    },

    move(y: number) {
      pull.distance = Math.max(0, y - pull.startY)
      pull.samples.push({ t: env.now(), y })
      if (pull.samples.length > 24) pull.samples.shift()
      motion.follow(pull.distance, pull.height)
    },

    forget() {
      pull.dragging = false
      pull.pointerId = null
      pull.touchId = null
    },

    release() {
      const velocity = releaseVelocity(pull.samples, env.now())
      const { distance, height } = pull
      const outcome = pull.dragging ? dragOutcome({ distance, height, velocity }) : "stay"
      pull.forget()
      if (outcome === "stay") motion.settle(distance)
      else letGoToClose({ content, motion, dismiss }, distance, releaseStrength({ distance, height, velocity }))
    },

    cancel() {
      pull.forget()
      motion.settle(pull.distance)
    },

    clear: motion.clear,
  }
  return pull
}

type Pull = ReturnType<typeof createPull>

/** Pointer capture fails when the pointer is already gone (lifted between events); the pull then simply ends. */
function capture(content: HTMLElement, pointerId: number, keep: boolean) {
  try {
    if (keep) content.setPointerCapture?.(pointerId)
    else if (content.hasPointerCapture?.(pointerId)) content.releasePointerCapture(pointerId)
  } catch {
    // Nothing to capture or release.
  }
}

/** A pointer drag selects text on its way in some browsers; a selection in the sheet is not what was meant. */
function dropSelectionIn(content: HTMLElement) {
  if (selectingIn(content)) content.ownerDocument.getSelection?.()?.removeAllRanges()
}

/** The handle and the header: any pointer, so a mouse on a narrow window can pull as well. */
function pointerHandlers(content: HTMLElement, pull: Pull, env: DragEnv) {
  function down(event: PointerEvent) {
    if (!event.isPrimary || event.button !== 0 || pull.busy() || !env.isPhone()) return
    const target = event.target instanceof Element ? event.target : null
    const zone = target?.closest("[data-drag-zone]")
    if (!target || !zone || !content.contains(zone) || target.closest(CONTROLS)) return
    pull.pointerId = event.pointerId
    pull.begin(event.clientX, event.clientY)
  }

  function finish(event: PointerEvent, how: "release" | "cancel") {
    capture(content, event.pointerId, false)
    if (how === "cancel") pull.cancel()
    else pull.release()
  }

  function move(event: PointerEvent) {
    if (event.pointerId !== pull.pointerId) return
    // No button held: the release whose pointerup never came, as after a fast trackpad flick (after Base UI).
    if (event.buttons === 0) return finish(event, "release")
    // Another button took over (a right click during the pull): it ends without closing.
    if (event.buttons % 2 === 0) return finish(event, "cancel")
    if (!pull.dragging) {
      if (event.clientY - pull.startY < SLOP_PX) return
      pull.startDragging(event.clientY)
      dropSelectionIn(content)
      // The moves keep coming to the sheet even when the finger leaves the handle.
      capture(content, event.pointerId, true)
    }
    event.preventDefault()
    pull.move(event.clientY)
  }

  function up(event: PointerEvent) {
    if (event.pointerId !== pull.pointerId) return
    finish(event, event.type === "pointercancel" ? "cancel" : "release")
  }

  return { down, move, up }
}

/** The rest of the sheet, by touch only: a pull down on content that is already at its top. */
function touchHandlers(content: HTMLElement, pull: Pull, env: DragEnv) {
  let lastScroll = Number.NEGATIVE_INFINITY
  let sideways = false

  function mayStart(target: Element | null): target is Element {
    if (!target || target.closest("[data-drag-zone]") || target.closest(BODY_OWN_GESTURE)) return false
    if (env.now() - lastScroll < AFTER_SCROLL_MS || selectingIn(content)) return false
    return !bodyKeepsTheGesture(target, content)
  }

  function start(event: TouchEvent) {
    if (event.touches.length !== 1 || pull.busy() || !env.isPhone()) return
    const target = event.target instanceof Element ? event.target : null
    if (!mayStart(target)) return
    const touch = event.touches[0]
    sideways = overSidewaysScroller(target, content)
    pull.touchId = touch.identifier
    pull.begin(touch.clientX, touch.clientY)
  }

  /** Decides whether this touch is a pull. False while it is not one, or not yet. */
  function isPull(touch: Touch, event: TouchEvent): boolean {
    if (pull.dragging) return true
    const intent = touchIntent(touch.clientX - pull.startX, touch.clientY - pull.startY, sideways)
    if (intent === "undecided") return false
    // A move the browser no longer lets us stop is already its scroll.
    if (intent === "scroll" || !event.cancelable) pull.forget()
    else pull.startDragging(touch.clientY)
    return pull.dragging
  }

  function move(event: TouchEvent) {
    if (pull.touchId === null) return
    const touch = [...event.touches].find((each) => each.identifier === pull.touchId)
    // A second finger (a pinch) is not a pull: the sheet goes back and the browser has the gesture.
    if (!touch || event.touches.length > 1) return pull.cancel()
    if (!isPull(touch, event)) return
    // The pull has to stop the browser from treating the same move as an overscroll.
    if (event.cancelable) event.preventDefault()
    pull.move(touch.clientY)
  }

  function end(event: TouchEvent) {
    if (pull.touchId === null || [...event.touches].some((each) => each.identifier === pull.touchId)) return
    if (event.type === "touchcancel") pull.cancel()
    else pull.release()
  }

  function scroll() {
    lastScroll = env.now()
  }

  return { start, move, end, scroll }
}

/** Listens for the pull on a sheet. The function it returns stops listening and puts the sheet back. */
export function attachPull(sheet: Attached, env: DragEnv = browserEnv): () => void {
  const { content } = sheet
  const pull = createPull(sheet, env)
  const pointer = pointerHandlers(content, pull, env)
  const touch = touchHandlers(content, pull, env)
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
  // A phone turned, or a window widened, mid-pull: from `sm` up there is no pull and nothing of one is left.
  const stopWatching = env.watchScreen(() => {
    pull.forget()
    pull.clear()
  })

  return () => {
    stopWatching()
    pull.clear()
    listening.abort()
  }
}
