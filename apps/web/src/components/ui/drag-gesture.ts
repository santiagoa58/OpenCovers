/**
 * Pulling a bottom sheet down to close it, on a phone. The sheet follows the finger; let go past a quarter of its
 * height, or with a flick, and it closes through the same door as its X, so whatever a screen does on close (ask
 * about unsaved changes, put the focus back) still happens. Let go sooner and it settles back.
 *
 * The gesture starts on the handle and the header, and anywhere else in the sheet when its content is already
 * scrolled to the top. From `sm` up a sheet is a side panel and a dialog is centred: nothing is dragged there.
 *
 * This file is the arithmetic of the gesture, with no page in it, so each rule can be tested on its own.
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

// Slower than this and the closing animation keeps its own pace; faster than the top one counts as the top one.
const MIN_RELEASE_VELOCITY = 0.2
const MAX_RELEASE_VELOCITY = 4
// The time the rest of the way would take at the finger's speed is kept between these.
const MIN_RELEASE_MS = 80
const MAX_RELEASE_MS = 360

/**
 * The share of its usual time (from about a fifth to all of it) the closing animation takes after a pull lets go:
 * the rest of the way at the finger's speed, so a hard flick does not slow down the moment the finger lifts. Taken
 * from Base UI's Drawer, which hands the same number to CSS as `--drawer-swipe-strength`.
 */
export function releaseStrength({ distance, height, velocity }: { distance: number; height: number; velocity: number }): number {
  const remaining = height - distance
  if (remaining <= 0 || velocity <= MIN_RELEASE_VELOCITY) return 1
  const ms = remaining / Math.min(velocity, MAX_RELEASE_VELOCITY)
  return Math.min(Math.max(ms, MIN_RELEASE_MS), MAX_RELEASE_MS) / MAX_RELEASE_MS
}

/** Whose a touch in the body is: the pull's, the content's own scroll, or not known yet. */
export type TouchIntent = "pull" | "scroll" | "undecided"

/** A first move this small says nothing yet. */
const FIRST_MOVE_PX = 2
// Over something that scrolls sideways (a row of chips), a touch waits until one direction has clearly won, and a
// sideways one must win by a margin. Taken from Base UI's Drawer: deciding on the first twitch would take a
// sideways scroll for a pull, and on iOS a move the pull keeps cannot be handed back to the browser.
const AXIS_SLOP_PX = 6
const AXIS_BIAS_PX = 2

/** Decides from how far a touch has moved (`dx` across, `dy` down) whether it is a pull, with `sideways` true over a sideways scroller. */
export function touchIntent(dx: number, dy: number, sideways: boolean): TouchIntent {
  const across = Math.abs(dx)
  const along = Math.abs(dy)
  if (!sideways) {
    if (across < FIRST_MOVE_PX && along < FIRST_MOVE_PX) return "undecided"
    return dy > 0 && across <= dy ? "pull" : "scroll"
  }
  if (across >= AXIS_SLOP_PX && across > along + AXIS_BIAS_PX) return "scroll"
  if (along < AXIS_SLOP_PX) return "undecided"
  return dy > 0 ? "pull" : "scroll"
}
