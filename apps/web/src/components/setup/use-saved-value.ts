import { useEffect, useRef } from "react";

/**
 * Calls `apply` when the saved value first arrives and each time it really changes. A refetch, or another card
 * saving a different part of the same record, brings the same value again: that must not wipe what is being typed.
 */
export function useSavedValue<T>(saved: T | undefined, apply: (saved: T) => void): void {
  const key = saved === undefined ? null : JSON.stringify(saved);
  const applied = useRef<string | null>(null);
  const latest = useRef({ saved, apply });
  latest.current = { saved, apply };
  useEffect(() => {
    if (key === null || key === applied.current) return;
    applied.current = key;
    const now = latest.current;
    if (now.saved !== undefined) now.apply(now.saved);
  }, [key]);
}
