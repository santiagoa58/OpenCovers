import { useCallback, useMemo, useState } from "react";
import { useScrollToSection } from "@/components/layout/navigation";
import type { ViewId } from "@/components/layout/nav-items";
import type { Role } from "@/lib/api";
import { hasUnsavedSettings } from "@/components/setup/use-unsaved-guard";
import { sectionForTarget } from "@/lib/settings-section";
import { hrefWith, setUrlParams, type UrlPatch } from "@/lib/url-state";

/** A screen that is opened starts at its top, not at the depth the one before it was scrolled to. */
export const startAtTop = () => document.scrollingElement?.scrollTo?.(0, 0);

/** The address of a screen (and of a place in Settings): what a link to it points at, for a new tab or a copy. */
export function viewHref(view: ViewId, to?: string): string {
  const section = view === "setup" && to ? sectionForTarget(to) : null;
  return hrefWith({ view, section, from: null, plan: null });
}

/** How the screens are opened from anywhere in the app: by the menus, by links into Settings, and the free times. */
export function useDashboardNavigation(active: ViewId, sectionParam: string | null, role: Role | undefined) {
  const [section, setSection] = useState<string | null>(null);
  // Leaving Settings with something typed and not saved waits here for the answer to the question.
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const show = useCallback((view: ViewId, to?: string, at?: UrlPatch) => {
    setSection(to ?? null);
    const target = to ? sectionForTarget(to) : undefined;
    const changedScreen = view !== active;
    if (changedScreen) startAtTop();
    setUrlParams({
      view,
      section: view === "setup" ? (target ?? (changedScreen ? null : sectionParam)) : null,
      // Where the free times were opened from matters only while they are open.
      from: null,
      plan: null,
      // Keep date, floor snapshot and party filters available on a return visit.
      // Tab changes are navigable; rapid time selection remains replace-only.
      ...at,
    });
  }, [active, sectionParam]);
  const goTo = useCallback((view: ViewId, to?: string, at?: UrlPatch) => {
    if (view !== active && hasUnsavedSettings()) setLeaving(() => () => show(view, to, at));
    else show(view, to, at);
  }, [active, show]);
  // The free times are in no menu: they open from where a booking is taken and remember that screen for the way back.
  const openFreeTimes = useCallback((at?: { date?: string; partySize?: number }) => {
    setSection(null);
    if (active !== "availability") startAtTop();
    setUrlParams({
      view: "availability",
      section: null,
      date: at?.date,
      party: at?.partySize ? String(at.partySize) : undefined,
      from: active === "availability" ? undefined : active,
      plan: null,
    });
  }, [active]);

  const sectionDone = useCallback(() => setSection(null), []);
  useScrollToSection(section, sectionDone);

  const navigation = useMemo(() => ({ goTo, openFreeTimes, role }), [goTo, openFreeTimes, role]);
  const unsaved = {
    asking: leaving !== null,
    leave: () => {
      leaving?.();
      setLeaving(null);
    },
    stay: () => setLeaving(null),
  };
  return { navigation, unsaved };
}
