import { useId } from "react";
import { cn } from "cn";
import { CalendarDaysIcon, LayoutGridIcon, MenuIcon, PlusIcon, UsersIcon } from "lucide-react";
import { AppLink } from "@/components/ui/app-link";
import { viewHref } from "@/components/use-dashboard-navigation";
import { ActivePill } from "@/components/ui/active-pill";
import { type MessageKey, useT } from "@/i18n";
import { inMenu, PlanIcon, type ViewId } from "./nav-items";

const TABS: { id: ViewId; labelKey: MessageKey; icon: typeof CalendarDaysIcon }[] = [
  { id: "floor", labelKey: "layout.tab.floor", icon: LayoutGridIcon },
  { id: "agenda", labelKey: "layout.tab.agenda", icon: CalendarDaysIcon },
  { id: "plan", labelKey: "layout.tab.plan", icon: PlanIcon },
  { id: "waitlist", labelKey: "layout.tab.waitlist", icon: UsersIcon },
];

// Written out, so the style sheet sees every class. With the + there are five places, so it stands in the middle.
const COLUMNS: Record<number, string> = { 4: "grid-cols-4", 5: "grid-cols-5" };

const TAB =
  "group relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-[0.6875rem] font-medium text-muted-foreground outline-none pill-ink focus-visible:ring-[3px] focus-visible:ring-ring/50";
// The capsule around the icon of the screen that is open; it slides to the next one.
const ICON = "pill-item flex h-7 w-14 max-w-full items-center justify-center rounded-full";
const PILL = "rounded-full bg-accent";

/**
 * Navigation for phones and tablets (below `lg`), along the bottom edge where the thumb rests: the screens of a
 * service, the one-tap way to add a reservation or a walk-in, and the rest behind More. With very large text
 * five words do not fit side by side, so the pictures stay and the words are only read out.
 */
export function BottomNav({
  active,
  onSelect,
  onAdd,
  planning = true,
  onMore,
}: {
  active: ViewId;
  onSelect: (view: ViewId) => void;
  /** Left out for someone who can only read. */
  onAdd?: () => void;
  /** False for someone who can only read: they have no seating plan to open. */
  planning?: boolean;
  onMore: () => void;
}) {
  const t = useT();
  const group = useId();
  // Three screens beside More, so the + has two places on each side: whoever plans seating gets the plan, and finds
  // the waitlist behind More; everyone else gets the waitlist.
  const tabs = TABS.filter((tab) => tab.id !== (planning ? "waitlist" : "plan"));
  // More is lit for a screen that lives in its menu. The free times are in no menu, so they light nothing.
  const elsewhere = inMenu(active) && !tabs.some((tab) => tab.id === active);
  const tab = (item: (typeof TABS)[number]) => {
    const isActive = active === item.id;
    return (
      <AppLink
        key={item.id}
        href={viewHref(item.id)}
        onNavigate={() => onSelect(item.id)}
        aria-current={isActive ? "page" : undefined}
        className={cn(TAB, isActive && "text-tint")}
      >
        <span className={cn(ICON, !isActive && "transition-colors group-hover:bg-muted")}>
          {isActive && <ActivePill group={group} value={item.id} className={PILL} />}
          <item.icon className="size-5" aria-hidden="true" />
        </span>
        <span className="max-w-full truncate px-1 max-2xs:sr-only">{t(item.labelKey)}</span>
      </AppLink>
    );
  };
  return (
    <nav
      aria-label={t("layout.tab.label")}
      data-testid="bottom-nav"
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-16px_rgb(0_0_0/0.25)] backdrop-blur-lg lg:hidden print:hidden"
    >
      <div className={cn("isolate mx-auto grid h-16 max-w-xl items-stretch px-2", COLUMNS[tabs.length + 1 + (onAdd ? 1 : 0)])}>
        {tabs.slice(0, 2).map(tab)}
        {onAdd && (
          // Above the capsule as it slides past from one side to the other.
          <div className="relative z-10 flex items-center justify-center">
            <button
              type="button"
              onClick={onAdd}
              aria-label={t("layout.tab.add")}
              className="flex size-13 max-w-full -translate-y-3 items-center max-2xs:size-11 max-2xs:-translate-y-2 justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 outline-none ring-4 ring-background press [--press-scale:0.92] hover:bg-primary/90 focus-visible:ring-ring/60"
            >
              <PlusIcon className="size-6" aria-hidden="true" />
            </button>
          </div>
        )}
        {tabs.slice(2).map(tab)}
        <button type="button" onClick={onMore} aria-current={elsewhere ? "page" : undefined} className={cn(TAB, elsewhere && "text-tint")}>
          <span className={cn(ICON, !elsewhere && "transition-colors group-hover:bg-muted")}>
            {elsewhere && <ActivePill group={group} value="more" className={PILL} />}
            <MenuIcon className="size-5" aria-hidden="true" />
          </span>
          <span className="max-w-full truncate px-1 max-2xs:sr-only">{t("layout.tab.more")}</span>
        </button>
      </div>
    </nav>
  );
}
