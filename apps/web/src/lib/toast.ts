import { createElement, isValidElement, type ReactNode } from "react";
import { type ExternalToast, toast as sonner } from "sonner";

/**
 * The app's notices. Every screen takes `toast` from here, not from the library, so that each kind behaves one way
 * everywhere: where it shows and how it looks is in `components/ui/sonner.tsx`, how long it stays is here.
 */

/** Something done ("Seated at table 23"): long enough to read it and reach Undo. */
export const NOTICE_MS = 7000;
/** Something that went wrong: longer, because it has to be understood, and it carries a close button. */
export const ERROR_NOTICE_MS = 10_000;

type Title = (() => ReactNode) | ReactNode;

// A screen reader hears the notices politely, after what it is reading. Something that went wrong interrupts.
function urgent(message: Title): Title {
  if (typeof message === "function" || isValidElement(message)) return message;
  return createElement("span", { role: "alert" }, message);
}

/** The library's `toast`, with the app's rules for what went wrong (`error`) and what needs care (`warning`). */
export const toast: typeof sonner = Object.assign((message: Title, data?: ExternalToast) => sonner(message, data), sonner, {
  error: (message: Title, data?: ExternalToast) =>
    sonner.error(urgent(message), { duration: ERROR_NOTICE_MS, closeButton: true, ...data }),
  warning: (message: Title, data?: ExternalToast) =>
    sonner.warning(message, { duration: ERROR_NOTICE_MS, closeButton: true, ...data }),
});
