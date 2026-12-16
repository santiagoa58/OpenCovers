import type { ReactNode } from "react";
import { LazyMotion, MotionConfig } from "motion/react";
import { ENTER } from "@/lib/motion";

const loadFeatures = () => import("@/lib/motion-features").then((module) => module.default);

/**
 * Motion for the whole app, loaded after the first paint so the first screen does not wait for it. Until then (and
 * in tests) the `m` parts draw as plain elements in their final place. `strict` turns a full `motion` component,
 * which would load everything at once, into an error.
 *
 * `reducedMotion="user"`: when the person asks for less motion, nothing travels or changes size; opacity and colour
 * still change (index.css does the same for CSS).
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      <MotionConfig reducedMotion="user" transition={ENTER}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}
