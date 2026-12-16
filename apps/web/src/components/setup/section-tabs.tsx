import { useEffect, useId, useRef, type KeyboardEvent, type Ref } from "react";
import { cn } from "cn";
import * as m from "motion/react-m";
import { ActivePill } from "@/components/ui/active-pill";
import { useT } from "@/i18n";
import type { SettingsTab } from "@/lib/settings-section";
import { tabAfterKey, tabId, type Section } from "./settings-sections";
import { useTabOverflow } from "./use-tab-overflow";

function SectionTab({ section, selected, group, buttonRef, onSelect, onKeyDown }: {
  section: Section;
  group: string;
  selected: boolean;
  buttonRef: Ref<HTMLButtonElement>;
  onSelect: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}) {
  const t = useT();
  return (
    <button
      ref={buttonRef}
      id={tabId(section.id)}
      type="button"
      role="tab"
      aria-selected={selected}
      aria-controls={`settings-${section.id}`}
      tabIndex={selected ? 0 : -1}
      onClick={onSelect}
      onKeyDown={onKeyDown}
      className={cn(
        "pill-item shrink-0 rounded-full border px-3.5 py-1.5 text-sm max-sm:min-h-11 font-medium pill-ink",
        "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        selected
          ? "border-transparent text-primary-foreground"
          : "text-muted-foreground hover:bg-accent hover:text-foreground",
      )}
    >
      {selected && <ActivePill group={group} value={section.id} className="-inset-px rounded-full bg-primary" />}
      <span>{t(section.label)}</span>
    </button>
  );
}

export function SectionTabs({
  ref,
  sections,
  active,
  onSelect,
}: {
  ref?: Ref<HTMLDivElement>;
  sections: Section[];
  active: string;
  onSelect: (id: SettingsTab) => void;
}) {
  const t = useT();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const { list, measure, style } = useTabOverflow();
  const group = useId();

  // The bar scrolls sideways on a narrow screen; keep the active tab in view, and in the middle where it can be, so
  // the faded edge that says "there is more" never lies over the tab that is selected.
  useEffect(() => {
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    refs.current[active]?.scrollIntoView?.({ block: "nearest", inline: "center", behavior: calm ? "auto" : "smooth" });
  }, [active]);

  const onKeyDown = (e: KeyboardEvent, index: number) => {
    const next = tabAfterKey(e.key, index, sections.length - 1);
    if (next === null) return;
    e.preventDefault();
    const id = sections[next].id;
    onSelect(id);
    refs.current[id]?.focus();
  };

  return (
    // Fixed under the top bar while the page scrolls. It lies above everything else that sticks in Settings (a
    // card's save bar is `z-[5]`), so a save bar reaching the top of the screen passes under the tabs, never over.
    <div
      ref={ref}
      data-testid="settings-tabs"
      className="sticky top-16 z-[6] -mx-4 border-b bg-background/95 px-4 backdrop-blur max-[18rem]:top-0 max-2xs:static sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8"
    >
      {/* `layoutScroll`: the bar scrolls sideways, and the pill must know where it was scrolled to when it sets off. */}
      <m.div
        layoutScroll
        ref={list}
        role="tablist"
        aria-label={t("setup.nav")}
        onScroll={measure}
        className="isolate flex gap-2 overflow-x-auto py-2 [scrollbar-width:none]"
        style={style}
      >
        {sections.map((section, index) => (
          <SectionTab
            key={section.id}
            section={section}
            selected={section.id === active}
            group={group}
            buttonRef={(el) => {
              refs.current[section.id] = el;
            }}
            onSelect={() => onSelect(section.id)}
            onKeyDown={(e) => onKeyDown(e, index)}
          />
        ))}
      </m.div>
    </div>
  );
}
