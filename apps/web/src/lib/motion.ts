/**
 * The motion tokens for Motion (the JS library), in its units: seconds and Bézier points. They are the same values
 * as the `@theme` of index.css, which CSS uses; `motion.test.ts` keeps the two equal. Read index.css for what each
 * one is for. Feature code takes these through the primitives in components/ui, not by number.
 */
import type { Transition } from "motion/react";

export const DURATION = {
  instant: 0.1,
  quick: 0.15,
  base: 0.2,
  gentle: 0.25,
  sheet: 0.3,
} as const;

type Bezier = [number, number, number, number];

export const EASE = {
  enter: [0.16, 1, 0.3, 1] as Bezier,
  exit: [0.4, 0, 1, 1] as Bezier,
  move: [0.65, 0, 0.35, 1] as Bezier,
  sheet: [0.32, 0.72, 0, 1] as Bezier,
} as const;

/** How far a row travels as it arrives, in px: `--motion-rise`. */
export const RISE = 6;

/**
 * Springs for what moves from one place to another and can be caught mid-way: a new tap redirects it with its speed
 * kept. No bounce: things settle, they do not wobble.
 */
export const SPRING = {
  /** The selected pill of a segmented control, a row of chips, the tabs, the navigation. */
  pill: { type: "spring", visualDuration: 0.22, bounce: 0 },
  /** Rows closing a gap or changing places. */
  layout: { type: "spring", visualDuration: 0.25, bounce: 0 },
} as const satisfies Record<string, Transition>;

export const ENTER: Transition = { duration: DURATION.base, ease: EASE.enter };
export const EXIT: Transition = { duration: DURATION.quick, ease: EASE.exit };

/**
 * Something on screen moving over in step with a CSS transition of `duration-gentle ease-move` beside it: the screen
 * beside the sidebar as the sidebar narrows or widens. The same length and curve, so the two edges stay together.
 */
export const ALONGSIDE: Transition = { duration: DURATION.gentle, ease: EASE.move };
