import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useT } from "@/i18n";
import type { Section } from "./settings-sections";

/**
 * Where tabs are cut off by the edge of a phone, that edge fades out, so it reads as "there is more this way".
 * Without it, three tabs that happened to fit exactly hid that a fourth existed. Returns the list to scroll, the
 * handler for its scroll, and the style that does the fading.
 */
export function useTabOverflow(sections: Section[]) {
  const t = useT();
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
  // Measured again when the tabs or their words change (another role, another language) and when the window does.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `sections` and `t` are what change the width of the tabs
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure, sections, t]);
  const fade = `linear-gradient(to right, ${more.left ? "transparent, black 2.5rem" : "black, black"}, ${more.right ? "black calc(100% - 2.5rem), transparent" : "black"})`;
  const style: CSSProperties | undefined = more.left || more.right ? { maskImage: fade, WebkitMaskImage: fade } : undefined;
  return { list, measure, style };
}
