import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  placeForSection,
  readSectionParam,
  setSectionParam,
  subscribeSectionParam,
  type SettingsExtra,
  type SettingsTab,
} from "@/lib/settings-section";
import { showElement } from "./show-element";
import type { Section } from "./settings-sections";

interface Target {
  tab: SettingsTab;
  extra?: SettingsExtra;
  anchor: string;
}

/** Waits for the element the search or a link asked for to be on the page and visible, then brings it into view. */
function useShowWhenReady(wanted: string | null, setWanted: (wanted: null) => void) {
  useEffect(() => {
    if (!wanted) return;
    let tries = 0;
    const timer = setInterval(() => {
      const el = document.getElementById(wanted);
      const ready = el !== null && el.closest("[hidden]") === null;
      if (!ready && ++tries < 60) return;
      clearInterval(timer);
      if (ready) showElement(el);
      setWanted(null);
    }, 50);
    return () => clearInterval(timer);
  }, [wanted, setWanted]);
}

/**
 * Where Settings is: the tab in the address, the tabs opened so far, the open rows of Extras, and the ways to move
 * (choose a tab, follow a link or a search result, open or close a row).
 */
export function useSettingsNavigation(sections: Section[]) {
  const param = useSyncExternalStore(subscribeSectionParam, readSectionParam, () => null);
  // The address may name a tab, or something inside one (a row of Extras, or a tab of the screen as it used to be).
  const place = placeForSection(param);
  const active = sections.find((s) => s.id === place?.tab)?.id ?? sections[0].id;

  // Sections opened at least once (the first mount fires their data fetches).
  const [opened, setOpened] = useState<SettingsTab[]>([active]);
  if (!opened.includes(active)) setOpened([...opened, active]);

  // The element the search or a link asked for. It is on the page a moment later: its tab mounts, its row opens, its
  // card loads.
  const [wanted, setWanted] = useState<string | null>(place?.anchor ?? null);

  // The open rows of Extras. A link that names a row opens it; rows opened by hand stay as they are.
  const [extras, setExtras] = useState<SettingsExtra[]>(place?.extra ? [place.extra] : []);
  const [seenParam, setSeenParam] = useState(param);
  if (param !== seenParam) {
    setSeenParam(param);
    if (place?.extra && !extras.includes(place.extra)) setExtras([...extras, place.extra]);
    if (place?.anchor) setWanted(place.anchor);
  }

  useShowWhenReady(wanted, setWanted);

  const toggleExtra = (id: SettingsExtra, open: boolean) => {
    setExtras(open ? [...extras.filter((other) => other !== id), id] : extras.filter((other) => other !== id));
    // The address follows the row, so a reload or a shared link comes back to it.
    setSectionParam(open ? id : "extras");
  };

  const reveal = (entry: Target) => {
    if (entry.extra && !extras.includes(entry.extra)) setExtras([...extras, entry.extra]);
    setSectionParam(entry.extra ?? entry.tab, "push");
    setWanted(entry.anchor);
  };

  // A tab chosen from far down the page starts at its top. Without this it showed its middle, or nothing at all
  // when it was shorter than the one before. Near the top of the page nothing moves.
  const bar = useRef<HTMLDivElement>(null);
  const select = (id: SettingsTab) => {
    const panel = document.getElementById(`settings-${active}`);
    const scrolledIn = bar.current && panel && panel.getBoundingClientRect().top < bar.current.getBoundingClientRect().bottom;
    setSectionParam(id, "push");
    if (scrolledIn) requestAnimationFrame(() => document.getElementById(`settings-${id}`)?.scrollIntoView?.({ block: "start" }));
  };

  return { active, opened, extras, toggleExtra, reveal, select, bar };
}
