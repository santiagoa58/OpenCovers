import { useEffect, useRef, type ReactNode } from "react";

/** What opens in place of the button that was pressed. It takes the focus the button had, so the keyboard goes on from there. */
export function TakesFocus({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <div ref={ref} tabIndex={-1} className={className} style={{ outline: "none" }}>
      {children}
    </div>
  );
}
