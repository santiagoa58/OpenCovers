/**
 * How a pulled sheet and the veil behind it are drawn. The pull only writes a phase and a few numbers on the two
 * elements; the classes below turn them into movement, so the look stays in CSS with the rest of the component and
 * keeps its duration and easing. Taken from Base UI's Drawer, which drives its popup the same way
 * (`data-swiping`, `--drawer-swipe-movement-y`, `--drawer-swipe-progress`, `--drawer-swipe-strength`).
 *
 * `data-swipe` is `drag` while the finger holds the sheet, `settle` while it goes back up and `dismiss` while it
 * closes. With no `data-swipe` nothing here applies, so a sheet at rest is drawn exactly as before.
 */

/** How far down the sheet is, in pixels. */
const OFFSET = "--sheet-swipe-y"
/** How far down it is as a share of its height, 0 to 1: the veil fades by it. */
const PROGRESS = "--sheet-swipe-progress"
/** The share of its usual time the closing animation takes after a flick (drag-gesture.ts, `releaseStrength`). */
const STRENGTH = "--sheet-swipe-strength"

// The exit animation (tw-animate-css) reads its duration from `--tw-animation-duration`, then `--tw-duration`: a
// flick shortens the component's own duration instead of replacing it.
const QUICKER_EXIT = "data-[swipe=dismiss]:[--tw-animation-duration:calc(var(--sheet-swipe-strength,1)*var(--tw-duration,150ms))]"

/**
 * Classes for the sheet: it sits where the finger put it, follows it at once and returns at the component's pace.
 * With less motion it is back in place at once, as nothing travels then (index.css); the finger still moves it.
 */
export const SWIPE_CONTENT_CLASS = [
  "max-sm:data-swipe:translate-y-[var(--sheet-swipe-y,0px)] max-sm:data-swipe:transition-[translate]",
  "data-[swipe=drag]:[--tw-duration:0s] data-[swipe=drag]:select-none motion-reduce:data-[swipe=settle]:[--tw-duration:0s]",
  QUICKER_EXIT,
].join(" ")

/** Classes for the veil: it fades as the sheet goes down, and comes back with it. */
export const SWIPE_OVERLAY_CLASS = [
  "max-sm:data-swipe:opacity-[calc(1-var(--sheet-swipe-progress,0))] max-sm:data-swipe:transition-opacity",
  "data-[swipe=drag]:[--tw-duration:0s]",
  QUICKER_EXIT,
].join(" ")

/** Longer than any settle: if no end of the transition is heard (the screen became wide meanwhile), tidy up anyway. */
const SETTLE_FALLBACK_MS = 1000

type Phase = "drag" | "settle" | "dismiss"

/** Writes the state of a pull on the sheet and its veil. */
export function sheetMotion(content: HTMLElement, overlay: () => HTMLElement | null) {
  let settleTimer: ReturnType<typeof setTimeout> | null = null

  function each(write: (el: HTMLElement) => void) {
    for (const el of [content, overlay()]) if (el) write(el)
  }

  function mark(phase: Phase) {
    each((el) => el.setAttribute("data-swipe", phase))
  }

  function place(distance: number, height: number) {
    content.style.setProperty(OFFSET, `${distance}px`)
    overlay()?.style.setProperty(PROGRESS, String(Math.min(1, Math.max(0, distance / Math.max(height, 1)))))
  }

  function settled(event: TransitionEvent) {
    if (event.target === content && event.propertyName === "translate") clear()
  }

  /** Back to rest: nothing of the pull is left on either element. */
  function clear() {
    if (settleTimer) clearTimeout(settleTimer)
    settleTimer = null
    content.removeEventListener("transitionend", settled)
    each((el) => {
      el.removeAttribute("data-swipe")
      for (const name of [OFFSET, PROGRESS, STRENGTH]) el.style.removeProperty(name)
    })
  }

  /** The sheet is `distance` pixels below its place, and the veil fades as it goes. */
  function follow(distance: number, height: number) {
    if (settleTimer) clear()
    place(distance, height)
    mark("drag")
  }

  /** Back up to its place from `distance` pixels down, at the component's own pace. */
  function settle(distance: number) {
    if (distance <= 0) return clear()
    mark("settle")
    place(0, 1)
    // With less motion it is back at once: there is no end of a transition to wait for.
    if (Number.parseFloat(getComputedStyle(content).transitionDuration) === 0) return clear()
    content.addEventListener("transitionend", settled)
    settleTimer = setTimeout(clear, SETTLE_FALLBACK_MS)
  }

  /** Closing from where the finger left it: the exit animation carries it the rest of the way, `strength` times as long. */
  function dismiss(strength: number) {
    each((el) => el.style.setProperty(STRENGTH, strength.toFixed(3)))
    mark("dismiss")
  }

  return { clear, follow, settle, dismiss }
}
