import { useState } from "react";

/**
 * One table or piece is picked out at a time, and only that one shows its handles: a plan where every table carries a
 * handle is hard to read on a phone, and a thumb that means to drag a table turns it instead. Left out by the owner
 * (`chosen` undefined), the plan keeps track of it itself.
 */
export function useNodeSelection(chosen: string | null | undefined, onSelect?: (key: string | null) => void) {
  const [own, setOwn] = useState<string | null>(null);
  const selected = chosen === undefined ? own : chosen;
  const select = (key: string | null) => {
    setOwn(key);
    onSelect?.(key);
  };
  return { selected, select };
}
