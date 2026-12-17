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
