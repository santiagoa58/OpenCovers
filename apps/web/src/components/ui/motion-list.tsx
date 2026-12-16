import type { ComponentProps, ReactNode } from "react";
import { AnimatePresence } from "motion/react";
import * as m from "motion/react-m";
import { ENTER, EXIT, RISE, SPRING } from "@/lib/motion";

/**
 * A list whose rows arrive and leave instead of popping: a booking seated out of "Arriving", a party added to the
 * waitlist, a filter that narrows the day. A row that leaves fades where it stands, then the rows under it close the
 * gap; a new one rises into place. One thing at a time, so two rows are never drawn over each other. What is there on
 * first paint (or when the whole list is new, keyed by day) just shows.
 *
 * Put the rows (`AnimatedRow`, each with its own `key`) straight inside. A change of many rows at once (a filter, a
 * day) is better shown as a new list: key the list by it, so it just shows. `quick` is for a list narrowed as someone
 * types: a row that no longer matches goes at once, so the answer is never held back by a fade.
 */
export function AnimatedRows({ quick = false, children }: { quick?: boolean; children: ReactNode }) {
  return (
    <AnimatePresence initial={false} custom={quick}>
      {children}
    </AnimatePresence>
  );
}

const VARIANTS = {
  hidden: { opacity: 0, y: RISE },
  shown: { opacity: 1, y: 0, transition: ENTER },
  // A row on its way out no longer takes a tap. `quick` comes from `AnimatedRows`.
  gone: (quick: boolean) => ({ opacity: 0, pointerEvents: "none" as const, transition: quick ? { duration: 0 } : EXIT }),
};
const ROW = { variants: VARIANTS, initial: "hidden", animate: "shown", exit: "gone" } as const;

/** One row of `AnimatedRows`, drawn as an `li`. It moves when the rows around it come and go (only its position: its words never stretch). */
export function AnimatedRow({ ref, ...props }: Omit<ComponentProps<typeof m.li>, keyof typeof ROW | "layout" | "transition" | "custom">) {
  return <m.li ref={ref} layout="position" {...ROW} transition={SPRING.layout} {...props} />;
}
