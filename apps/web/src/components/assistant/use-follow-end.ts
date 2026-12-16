import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChatStatus, UIMessage } from "ai";

/**
 * Keeps the end of the conversation in view while it grows, but only while the person is at that end: scrolling up
 * to read stops the following, and `away` says so for a button that brings them back.
 */
export function useFollowEnd(messages: UIMessage[], status: ChatStatus, error: Error | undefined, working: boolean) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [away, setAway] = useState(false);

  const toEnd = useCallback(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: every new message, state or error can add height.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !following.current) return;
    // Changes to approve are read from the first one down, so the answer stops there instead of at its last line.
    const first = working ? null : el.querySelector("[data-pending-change]");
    if (first) el.scrollTop += first.getBoundingClientRect().top - el.getBoundingClientRect().top - 12;
    else toEnd();
  }, [messages, status, error]);

  // A preview grows when its reservation arrives, which is no change to the messages.
  useEffect(() => {
    if (!content.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (following.current) toEnd();
    });
    observer.observe(content.current);
    return () => observer.disconnect();
  }, [toEnd]);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    following.current = atEnd;
    setAway(!atEnd);
  };

  /** Follow again, from now on. */
  const follow = () => {
    following.current = true;
    setAway(false);
  };

  /** Look at the first change that waits, and stay there while the conversation grows. */
  const showFirstPending = () => {
    following.current = false;
    scroller.current?.querySelector("[data-pending-change]")?.scrollIntoView({ block: "center", behavior: "smooth" });
  };

  return { scroller, content, away, onScroll, toEnd, follow, showFirstPending };
}
