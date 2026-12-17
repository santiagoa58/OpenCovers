import { type ReactNode, useId } from "react";
import { PanelLeftCloseIcon, PanelLeftOpenIcon } from "lucide-react";
import { cn } from "cn";
import { useReducedMotion } from "motion/react";
import * as m from "motion/react-m";
import { BrandLogo } from "@/components/brand/brand-mark";
import { AppLink } from "@/components/ui/app-link";
import { viewHref } from "@/components/use-dashboard-navigation";
import { ActivePill } from "@/components/ui/active-pill";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { LanguageSelect } from "./language-select";
import { ThemeToggle } from "./theme-toggle";
import { ALONGSIDE } from "@/lib/motion";
import { useUiStore } from "@/stores/ui-store";
import type { Role } from "@/lib/api";
import { useT } from "@/i18n";
import { NAV, type ViewId } from "./nav-items";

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
  const group = useId();
  return (
    <nav aria-label={t("layout.nav.main")} className="isolate flex-1 space-y-1 overflow-x-hidden overflow-y-auto p-3">
      {NAV.filter((item) => (!item.adminOnly || role === "admin") && !(item.hiddenForRead && role === "read")).map((item) => {
        const isActive = active === item.id;
        return (
          <AppLink
            key={item.id}
            href={viewHref(item.id)}
            onNavigate={() => onSelect(item.id)}
            aria-current={isActive ? "page" : undefined}
            title={collapsed ? t(item.labelKey) : undefined}
            // The icon stands in the same place whether the sidebar is wide or narrow; only the words come and go.
            className={cn(
              "pill-item flex w-full items-center gap-3 overflow-hidden rounded-lg px-3 py-2.5 text-sm font-medium text-muted-foreground outline-none pill-ink press-soft hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 max-lg:py-3.5 max-lg:text-base",
              isActive && "text-accent-foreground hover:bg-transparent",
            )}
          >
            {/* The lit row and its bar slide together to the screen that is opened. */}
            {isActive && (
              <ActivePill group={group} value={item.id} className="rounded-lg bg-accent">
                <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full bg-primary" />
              </ActivePill>
            )}
            <item.icon className="size-[1.125rem] shrink-0" />
            <Label hidden={collapsed}>{t(item.labelKey)}</Label>
          </AppLink>
        );
      })}
    </nav>
  );
}

// The two widths of the sidebar: wide, and as narrow as an icon with its padding on both sides.
const WIDE = "15rem";
const NARROW = "4.125rem";

/**
 * The words of a row of the sidebar. In a narrow sidebar they fade out where they stand (the screen reader still
 * reads them); the sidebar's edge clips them as it closes over them.
 */
function Label({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  return <span className={cn("whitespace-nowrap transition-opacity", hidden && "opacity-0")}>{children}</span>;
}

/**
 * Desktop sidebar (from `lg` up). It can collapse to icons; the choice is remembered.
 *
 * The column it takes in the page changes width at once, and the screen beside it slides over by the same amount
 * (`BesideSidebar`), so the screen is laid out once, not on every frame. The panel drawn in the column widens or
 * narrows with it, on the same clock and curve, so the two edges stay together; its icons stay where they are and
 * only the words fade. With less motion it changes at once and the words still fade.
 */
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
  const width = collapsed ? NARROW : WIDE;
  const reduce = useReducedMotion() === true;

  return (
    <aside data-beside-page="" style={{ width }} className="sticky top-0 z-20 hidden h-dvh shrink-0 print:hidden lg:block">
      <m.div
        initial={false}
        animate={{ width }}
        transition={reduce ? { duration: 0 } : ALONGSIDE}
        className="theme-sidebar absolute inset-y-0 left-0 flex flex-col overflow-hidden border-r"
      >
        {/* The mark stands over the icons in both widths; the name fades with the words. */}
        <div className="flex h-16 shrink-0 items-center border-b px-4.25">
          <BrandLogo wordmarkClassName={cn("whitespace-nowrap transition-opacity", collapsed && "opacity-0")} />
        </div>

        <NavList active={active} onSelect={onSelect} role={role} collapsed={collapsed} />

        <div className="border-t p-3">
          <button
            type="button"
            onClick={toggle}
            aria-label={collapsed ? t("layout.nav.expand") : t("layout.nav.collapse")}
            aria-expanded={!collapsed}
            className="flex w-full items-center gap-3 overflow-hidden rounded-lg px-3 py-2 text-sm text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {collapsed ? <PanelLeftOpenIcon className="size-[1.125rem] shrink-0" /> : <PanelLeftCloseIcon className="size-[1.125rem] shrink-0" />}
            <Label hidden={collapsed}>{t("layout.nav.collapseShort")}</Label>
          </button>
        </div>
      </m.div>
    </aside>
  );
}

/**
 * The screen beside the sidebar: it slides over as the sidebar narrows or widens, in step with it. Only this part
 * follows the sidebar's state, so the screen inside is not drawn again for it.
 */
export function BesideSidebar({ className, children }: { className?: string; children: ReactNode }) {
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  return (
    <m.div layout="position" layoutDependency={collapsed} transition={ALONGSIDE} className={className}>
      {children}
    </m.div>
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
