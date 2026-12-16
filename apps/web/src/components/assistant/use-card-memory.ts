import { useCallback, useState } from "react";
import type { Reservation } from "@/lib/api";

/** What the cards of the conversation tell it: each reservation as it was shown, and whether each card can be applied. */
export function useCardMemory() {
  const [before, setBefore] = useState<Record<string, Reservation>>({});
  const remember = useCallback((callId: string, reservation: Reservation) => {
    setBefore((known) => (known[callId] === reservation ? known : { ...known, [callId]: reservation }));
  }, []);

  const [ready, setReady] = useState<Record<string, boolean>>({});
  const reportReady = useCallback((callId: string, isReady: boolean) => {
    setReady((known) => (known[callId] === isReady ? known : { ...known, [callId]: isReady }));
  }, []);
  return { before, remember, ready, reportReady };
}
