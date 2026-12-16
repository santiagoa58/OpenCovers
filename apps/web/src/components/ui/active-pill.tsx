import type { ReactNode } from "react";
import { cn } from "cn";
import * as m from "motion/react-m";
import { SPRING } from "@/lib/motion";

/**
 * The mark of the chosen one in a row of choices (a segmented control, filter chips, tabs, the navigation). There is
 * one per row: it is drawn inside the chosen item and, when the choice changes, slides from the old one to the new.
 * `group` names the row (one `useId()` per row), so two rows on a screen never trade pills.
 *
 * The item it sits in is a `pill-item` (its contents lie above the pill) and the row is `isolate`; see index.css.
 * It moves only when `value` changes, so a row pushed around by the page does not make it chase its item.
 */
export function ActivePill({ group, value, className, children }: { group: string; value: string; className?: string; children?: ReactNode }) {
  return (
    <m.span
      aria-hidden="true"
      data-slot="active-pill"
      layoutId={`${group}-pill`}
      layoutDependency={value}
      transition={SPRING.pill}
      className={cn("pointer-events-none absolute inset-0 z-0", className)}
    >
      {children}
    </m.span>
  );
}
