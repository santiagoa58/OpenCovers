import { createContext, useContext, useEffect } from "react";
import type { Role } from "@/lib/api";
import type { UrlPatch } from "@/lib/url-state";
import type { ViewId } from "./nav-items";

export interface Navigation {
  /**
   * Opens a screen, and scrolls to one of its sections when it has them (the ids of Settings). `at` is what the screen
   * shows once open (a day, a time, the plan of a day): it goes with the screen, so it waits with it when leaving
   * Settings asks first.
   */
  goTo: (view: ViewId, section?: string, at?: UrlPatch) => void;
  /**
   * Opens the free times of a day for a party size (the day and size being looked at when none is given), and
   * remembers the screen it was opened from, to come back to.
   */
  openFreeTimes?: (at?: { date?: string; partySize?: number }) => void;
  /** The role in the current venue. */
  role?: Role;
}

const NavigationContext = createContext<Navigation | null>(null);

export const NavigationProvider = NavigationContext.Provider;

/** Null outside the dashboard, so a screen shown on its own offers no link to another one. */
export function useNavigation(): Navigation | null {
  return useContext(NavigationContext);
}

/**
 * Whether the role can change the venue's setup: add tables, opening hours and pieces of the floor. The engine lets
 * only an admin do these, so nobody else is offered a form that would be refused.
 */
export const canEditSetup = (role?: Role): boolean => role === "admin";

/**
 * Scrolls to the Settings section `settings-{section}` once it is on the page, then calls `done`. A screen draws its
 * sections a moment after it opens, so it looks a few times (twice a second for up to two seconds) before giving up.
 */
export function useScrollToSection(section: string | null, done: () => void): void {
  useEffect(() => {
    if (!section) return;
    let tries = 0;
    const timer = setInterval(() => {
      const el = document.getElementById(`settings-${section}`);
      if (el || ++tries >= 20) {
        clearInterval(timer);
        el?.scrollIntoView?.({ behavior: "smooth" });
        done();
      }
    }, 100);
    return () => clearInterval(timer);
  }, [section, done]);
}
