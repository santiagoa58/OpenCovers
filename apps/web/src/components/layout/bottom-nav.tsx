import { cn } from "cn";
import { CalendarDaysIcon, LayoutGridIcon, MenuIcon, PlusIcon, UsersIcon } from "lucide-react";
import { type MessageKey, useT } from "@/i18n";
import { inMenu, type ViewId } from "./nav-items";

const TABS: { id: ViewId; labelKey: MessageKey; icon: typeof CalendarDaysIcon }[] = [
  { id: "floor", labelKey: "layout.tab.floor", icon: LayoutGridIcon },
  { id: "agenda", labelKey: "layout.tab.agenda", icon: CalendarDaysIcon },
  { id: "waitlist", labelKey: "layout.tab.waitlist", icon: UsersIcon },
];

const TAB =
  "group relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl text-[0.6875rem] font-medium text-muted-foreground outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95";

/**
 * Navigation for phones and tablets (below `lg`), along the bottom edge where the thumb rests: the three screens of
 * a service, the one-tap way to add a reservation or a walk-in, and the rest behind More. With very large text
 * five words do not fit side by side, so the pictures stay and the words are only read out.
 */
export function BottomNav({
  active,
  onSelect,
  onAdd,
  onMore,
}: {
  active: ViewId;
  onSelect: (view: ViewId) => void;
  /** Left out for someone who can only read. */
  onAdd?: () => void;
  onMore: () => void;
}) {
  const t = useT();
  // More is lit for a screen that lives in its menu. The free times are in no menu, so they light nothing.
  const elsewhere = inMenu(active) && !TABS.some((tab) => tab.id === active);
  const tab = (item: (typeof TABS)[number]) => {
    const isActive = active === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onSelect(item.id)}
        aria-current={isActive ? "page" : undefined}
        className={cn(TAB, isActive && "text-tint")}
      >
        <span
          className={cn(
            "flex h-7 w-14 max-w-full items-center justify-center rounded-full transition-[background-color,transform] duration-200",
            isActive ? "bg-accent" : "group-hover:bg-muted",
          )}
        >
          <item.icon className="size-5" aria-hidden="true" />
        </span>
        <span className="max-w-full truncate px-1 max-2xs:sr-only">{t(item.labelKey)}</span>
      </button>
    );
  };
  return (
    <nav
      aria-label={t("layout.tab.label")}
      data-testid="bottom-nav"
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-16px_rgb(0_0_0/0.25)] backdrop-blur-lg lg:hidden print:hidden"
    >
      <div className={cn("mx-auto grid h-16 max-w-xl items-stretch px-2", onAdd ? "grid-cols-5" : "grid-cols-4")}>
        {tab(TABS[0])}
        {tab(TABS[1])}
        {onAdd && (
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={onAdd}
              aria-label={t("layout.tab.add")}
              className="flex size-13 max-w-full -translate-y-3 items-center max-2xs:size-11 max-2xs:-translate-y-2 justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 outline-none ring-4 ring-background transition-transform duration-150 hover:bg-primary/90 focus-visible:ring-ring/60 active:scale-90"
            >
              <PlusIcon className="size-6" aria-hidden="true" />
            </button>
          </div>
        )}
        {tab(TABS[2])}
        <button type="button" onClick={onMore} aria-current={elsewhere ? "page" : undefined} className={cn(TAB, elsewhere && "text-tint")}>
          <span
            className={cn(
              "flex h-7 w-14 max-w-full items-center justify-center rounded-full transition-colors duration-200",
              elsewhere ? "bg-accent" : "group-hover:bg-muted",
            )}
          >
            <MenuIcon className="size-5" aria-hidden="true" />
          </span>
          <span className="max-w-full truncate px-1 max-2xs:sr-only">{t("layout.tab.more")}</span>
        </button>
      </div>
    </nav>
  );
}
