import type { ComponentProps, ReactNode } from "react";
import { AnimatePresence, useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { DURATION, EASE, ENTER, EXIT, RISE, SPRING } from "@/lib/motion";

/**
 * A list whose rows arrive and leave instead of popping: a booking seated out of "Arriving", a party added to the
 * waitlist, a filter that narrows the day. A row that leaves fades where it stands, then folds shut, so the rows under
 * it, the edge of the card around them and whatever follows the list all close the gap together (nothing is cut off
 * and nothing jumps); a new one rises into place once the rows under it have made room. One thing at a time, so two
 * rows are never drawn over each other. With less motion the row only fades and the gap closes at once. What is
 * there on first paint (or when the whole list is new, keyed by day) just shows.
 *
 * Put the rows (`AnimatedRow`, each with its own `key`) straight inside. A change of many rows at once (a filter, a
 * day) is better shown as a new list: key the list by it, so it just shows. `quick` is for a list narrowed as someone
 * types: a row that no longer matches goes at once, so the answer is never held back by a fade.
 */
export function AnimatedRows({ quick = false, children }: { quick?: boolean; children: ReactNode }) {
  const leave = howRowsLeave(quick, useReducedMotion() === true);
  return (
    <AnimatePresence initial={false} custom={leave}>
      {children}
    </AnimatePresence>
  );
}

/** How a row leaves: `at-once` as someone types, `fade` with less motion, `fold` (fade, then fold shut) otherwise. */
type Leave = "at-once" | "fade" | "fold";

function howRowsLeave(quick: boolean, reduce: boolean): Leave {
  if (quick) return "at-once";
  return reduce ? "fade" : "fold";
}

// The fold starts once the row has faded, so its words never squeeze; the borders fold too, so no line is left.
const FOLD = { height: 0, paddingTop: 0, paddingBottom: 0, borderTopWidth: 0, borderBottomWidth: 0, overflow: "hidden" } as const;
const FOLD_TRANSITION = { default: { duration: DURATION.base, ease: EASE.move, delay: DURATION.quick }, opacity: EXIT };

const VARIANTS = {
  hidden: { opacity: 0, y: RISE },
  // A new row waits while the rows under it make room (they move as soon as it takes its place), so it never shows
  // through one still passing over it; as someone types it comes at once.
  shown: (leave: Leave) => ({ opacity: 1, y: 0, transition: leave === "at-once" ? ENTER : { ...ENTER, delay: DURATION.quick } }),
  // A row on its way out no longer takes a tap. How it goes comes from `AnimatedRows`.
  gone: (leave: Leave) => {
    if (leave === "at-once") return { opacity: 0, pointerEvents: "none" as const, transition: { duration: 0 } };
    if (leave === "fade") return { opacity: 0, pointerEvents: "none" as const, transition: EXIT };
    return { opacity: 0, pointerEvents: "none" as const, ...FOLD, transition: FOLD_TRANSITION };
  },
};
const ROW = { variants: VARIANTS, initial: "hidden", animate: "shown", exit: "gone" } as const;

/** One row of `AnimatedRows`, drawn as an `li`. It moves when the rows around it come and go (only its position: its words never stretch). */
export function AnimatedRow({ ref, ...props }: Omit<ComponentProps<typeof m.li>, keyof typeof ROW | "layout" | "transition" | "custom">) {
  return <m.li ref={ref} layout="position" {...ROW} transition={SPRING.layout} {...props} />;
}
