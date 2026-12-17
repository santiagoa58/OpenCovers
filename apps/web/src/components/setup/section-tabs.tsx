import { useEffect, useRef, type Ref } from "react";
import * as m from "motion/react-m";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useT } from "@/i18n";
import { tabId, type Section } from "./settings-sections";
import { useTabOverflow } from "./use-tab-overflow";

/**
 * The tabs of Settings, under the `Tabs` of `ui/tabs` that `SetupView` puts around them and their panels: Radix moves
 * between them with the arrow keys, Home and End, and the chosen one has the pill that slides.
 */
export function SectionTabs({ ref, sections, active }: { ref?: Ref<HTMLDivElement>; sections: Section[]; active: string }) {
  const t = useT();
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const { list, measure, style } = useTabOverflow();

  // The bar scrolls sideways on a narrow screen; keep the active tab in view, and in the middle where it can be, so
  // the faded edge that says "there is more" never lies over the tab that is selected.
  useEffect(() => {
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    refs.current[active]?.scrollIntoView?.({ block: "nearest", inline: "center", behavior: calm ? "auto" : "smooth" });
  }, [active]);

  return (
    // Fixed under the top bar while the page scrolls. It lies above everything else that sticks in Settings (a
    // card's save bar is `z-[5]`), so a save bar reaching the top of the screen passes under the tabs, never over.
    <div
      ref={ref}
      data-testid="settings-tabs"
      className="sticky top-16 z-[6] -mx-4 border-b bg-background/95 px-4 backdrop-blur max-[18rem]:top-0 max-2xs:static sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8"
    >
      <TabsList asChild variant="pill" aria-label={t("setup.nav")} className="flex w-full overflow-x-auto py-2 [scrollbar-width:none]">
        {/* `layoutScroll`: the bar scrolls sideways, and the pill must know where it was scrolled to when it sets off. */}
        <m.div layoutScroll ref={list} onScroll={measure} style={style}>
          {sections.map((section) => (
            <TabsTrigger
              key={section.id}
              ref={(el) => {
                refs.current[section.id] = el;
              }}
              value={section.id}
              id={tabId(section.id)}
              aria-controls={`settings-${section.id}`}
            >
              {t(section.label)}
            </TabsTrigger>
          ))}
        </m.div>
      </TabsList>
    </div>
  );
}
