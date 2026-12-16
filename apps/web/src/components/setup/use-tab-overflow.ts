import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

/**
 * Where tabs are cut off by the edge of a phone, that edge fades out, so it reads as "there is more this way".
 * Without it, three tabs that happened to fit exactly hid that a fourth existed. Returns the list to scroll, the
 * handler for its scroll, and the style that does the fading.
 */
export function useTabOverflow() {
  const list = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  const measure = useCallback(() => {
    const el = list.current;
    if (!el) return;
    const hiddenLeft = el.scrollLeft;
    const hiddenRight = el.scrollWidth - el.clientWidth - el.scrollLeft;
    const next = { left: hiddenLeft > 4, right: hiddenRight > 4 };
    setMore((now) => (now.left === next.left && now.right === next.right ? now : next));
  }, []);
  // Measured again after each render, since that is when the tabs or their words change (another role, another
  // language); `measure` keeps the state as it is when nothing moved.
  useEffect(() => {
    measure();
  });
  // And when the window changes.
  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);
  const fade = `linear-gradient(to right, ${more.left ? "transparent, black 2.5rem" : "black, black"}, ${more.right ? "black calc(100% - 2.5rem), transparent" : "black"})`;
  const style: CSSProperties | undefined = more.left || more.right ? { maskImage: fade, WebkitMaskImage: fade } : undefined;
  return { list, measure, style };
}
