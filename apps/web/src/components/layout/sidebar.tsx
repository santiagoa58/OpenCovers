import {
  CalendarDaysIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  LayoutGridIcon,
  SettingsIcon,
  UserCogIcon,
  UsersIcon,
} from "lucide-react";
import { cn } from "cn";
import { BrandLogo, BrandMark } from "@/components/brand/brand-mark";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { LanguageSelect } from "./language-select";
import { ThemeToggle } from "./theme-toggle";
import { useUiStore } from "@/stores/ui-store";
import type { Role } from "@/lib/api";
import { t, useT, type MessageKey } from "@/i18n";

export type ViewId =
  | "agenda"
  | "floor"
  | "availability"
  | "waitlist"
  | "setup"
  | "team";

const NAV: {
  id: ViewId;
  labelKey: MessageKey;
  icon: typeof CalendarDaysIcon;
  adminOnly?: boolean;
}[] = [
  { id: "floor", labelKey: "layout.nav.floor", icon: LayoutGridIcon },
  { id: "agenda", labelKey: "layout.nav.agenda", icon: CalendarDaysIcon },
  { id: "waitlist", labelKey: "layout.nav.waitlist", icon: UsersIcon },
  { id: "setup", labelKey: "layout.nav.setup", icon: SettingsIcon },
  { id: "team", labelKey: "layout.nav.team", icon: UserCogIcon, adminOnly: true },
];

/**
 * The name of a screen, as the sidebar shows it. The free times of a day are a screen without an entry in the menu:
 * they are reached from where a booking is taken (the New reservation form, the + sheet), so they carry their own title.
 */
export const viewLabel = (id: ViewId): string => {
  if (id === "availability") return t("availability.title");
  const item = NAV.find((n) => n.id === id);
  return item ? t(item.labelKey) : "";
};

/** Whether the screen has an entry in the menu, and so a place to be marked as the current one. */
export const inMenu = (id: ViewId): boolean => NAV.some((n) => n.id === id);

function NavList({
  active,
  onSelect,
  role,
  collapsed = false,
}: {
  active: ViewId;
  onSelect: (view: ViewId) => void;
  role?: Role;
  collapsed?: boolean;
}) {
  const t = useT();
  return (
    <nav aria-label={t("layout.nav.main")} className="flex-1 space-y-1 overflow-y-auto p-3">
      {NAV.filter((item) => !item.adminOnly || role === "admin").map((item) => {
        const isActive = active === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            aria-current={isActive ? "page" : undefined}
            title={collapsed ? t(item.labelKey) : undefined}
            className={cn(
              "relative flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 max-lg:py-3.5 max-lg:text-base",
              collapsed && "justify-center px-0",
              isActive && "bg-accent text-accent-foreground",
            )}
          >
            {isActive && (
              <span
                aria-hidden="true"
                className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-primary"
              />
            )}
            <item.icon className="size-[1.125rem] shrink-0" />
            <span className={cn(collapsed && "sr-only")}>{t(item.labelKey)}</span>
          </button>
        );
      })}
    </nav>
  );
}

/** Desktop sidebar (from `lg` up). It can collapse to icons; the choice is remembered. */
export function Sidebar({
  active,
  onSelect,
  role,
}: {
  active: ViewId;
  onSelect: (view: ViewId) => void;
  role?: Role;
}) {
  const t = useT();
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggle = useUiStore((s) => s.toggleSidebar);

  return (
    <aside
      className={cn(
        "theme-sidebar sticky top-0 hidden h-dvh shrink-0 flex-col border-r transition-[width] duration-200 print:hidden lg:flex",
        collapsed ? "w-[4.5rem]" : "w-60",
      )}
    >
      <div
        className={cn(
          "flex h-16 items-center border-b",
          collapsed ? "justify-center" : "px-5",
        )}
      >
        {collapsed ? <BrandMark className="size-8 text-brand" /> : <BrandLogo />}
      </div>

      <NavList active={active} onSelect={onSelect} role={role} collapsed={collapsed} />

      <div className="border-t p-3">
        <button
          type="button"
          onClick={toggle}
          aria-label={collapsed ? t("layout.nav.expand") : t("layout.nav.collapse")}
          aria-expanded={!collapsed}
          className={cn(
            "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
            collapsed && "justify-center px-0",
          )}
        >
          {collapsed ? (
            <PanelLeftOpenIcon className="size-[1.125rem]" />
          ) : (
            <>
              <PanelLeftCloseIcon className="size-[1.125rem]" />
              {t("layout.nav.collapseShort")}
            </>
          )}
        </button>
      </div>
    </aside>
  );
}

/** The whole menu for screens below `lg`, behind More in the bottom bar: a sheet on a phone, a panel on a tablet. */
export function MobileNav({
  open,
  onOpenChange,
  active,
  onSelect,
  role,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  active: ViewId;
  onSelect: (view: ViewId) => void;
  role?: Role;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="theme-sidebar sm:max-w-xs lg:hidden" aria-describedby={undefined}>
        <SheetHeader className="border-b-0 pb-1">
          <SheetTitle asChild>
            <BrandLogo wordmarkClassName="max-2xs:hidden" />
          </SheetTitle>
        </SheetHeader>
        <NavList
          active={active}
          onSelect={(view) => {
            onSelect(view);
            onOpenChange(false);
          }}
          role={role}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:hidden">
          <LanguageSelect named />
          <ThemeToggle named />
        </div>
      </SheetContent>
    </Sheet>
  );
}
