import { useState } from "react";

/**
 * The class for what takes the place of a skeleton: it fades in where the skeleton stood (`animate-fade`), so the
 * swap reads as the page filling in rather than a flash. Put it on the root of what replaces the skeleton; that root
 * stands where the skeleton stood, so nothing moves. What was already there when the part first drew (cached data)
 * just shows: only an arrival after waiting is animated. A wait that comes back (another day being read) is shown
 * again the same way.
 *
 * `subject` is what is being waited for, for a part that shows one thing after another (one reservation, then
 * another): a new one starts over, so one that is already at hand just shows.
 */
export function useArrival(waiting: boolean, subject?: string | null): string | undefined {
  const [state, setState] = useState({ subject, waited: waiting });
  if (subject !== state.subject) setState({ subject, waited: waiting });
  else if (waiting && !state.waited) setState({ subject, waited: true });
  return state.waited && !waiting ? "animate-fade" : undefined;
}
