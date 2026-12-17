import { useState } from "react";

export type Step = "choose" | "summary" | "details";

/** The step shown, and whether the guest has moved off the first one (only then does a step's heading take focus). */
export function useBookingStep() {
  const [step, setStepState] = useState<Step>("choose");
  const [moved, setMoved] = useState(false);
  const setStep = (next: Step) => {
    setMoved(true);
    setStepState(next);
  };
  return { step, moved, setStep };
}
