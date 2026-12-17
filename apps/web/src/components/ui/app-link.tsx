import type { ComponentProps, MouseEvent } from "react";

/**
 * A link to another place in the app. A plain left click is handled in the app (`onNavigate`, no page load); a click
 * with Ctrl, Cmd, Shift or Alt, a middle click and "open in a new tab" are left to the browser, which opens `href`.
 */
export function AppLink({ href, onNavigate, onClick, ...props }: ComponentProps<"a"> & { href: string; onNavigate: () => void }) {
  const follow = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (props.target && props.target !== "_self") return;
    event.preventDefault();
    onNavigate();
  };
  return <a href={href} onClick={follow} {...props} />;
}
