import { useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { ServerBanner } from "@/components/server-banner";
import { useT } from "@/i18n";
import type { Role } from "@/lib/api";
import { todayIso } from "@/lib/date";
import { useUrlParam, validDate } from "@/lib/url-state";
import { ConfirmDialog } from "./confirm-dialog";
import { LazyAssistantDock } from "./assistant/assistant-lazy";
import { DashboardContent } from "./dashboard-content";
import { NavigationProvider } from "./layout/navigation";
import { BottomNav } from "./layout/bottom-nav";
import { QuickAdd } from "./layout/quick-add";
import { BesideSidebar, MobileNav, Sidebar } from "./layout/app-sidebar";
import { viewLabel, type ViewId } from "./layout/nav-items";
import { Topbar } from "./layout/topbar";
import { SavedPlanDialog } from "./seating-plan/saved-plan-dialog";
import { UndoPlanDialog } from "./seating-plan/undo-plan-dialog";
import { startAtTop, useDashboardNavigation } from "./use-dashboard-navigation";
import { useOpenVenue } from "./use-open-venue";

const VIEWS: ViewId[] = ["floor", "agenda", "plan", "availability", "waitlist", "setup", "team"];

export function Dashboard() {
  const t = useT();
  const { data: session } = authClient.useSession();
  const open = useOpenVenue();
  const { openVenueId, role, timezone } = open;
  const viewParam = useUrlParam("view");
  const sectionParam = useUrlParam("section");
  const requestedView = VIEWS.find((view) => view === viewParam) ?? (sectionParam ? "setup" : "floor");
  const [navOpen, setNavOpen] = useState(false);
  const [adding, setAdding] = useState(false);

  // The seating plan of a day opens over the screen it was opened from, which is there again when it closes.
  const planParam = useUrlParam("plan");
  const planDate = validDate(planParam) && role && role !== "read" && planParam >= todayIso() ? planParam : null;
  useEffect(() => {
    if (planDate) startAtTop();
  }, [planDate]);
  const active: ViewId = redirected(requestedView, role);
  // A day's plan is open over whatever screen it was opened from: the menu marks Plan, where its days are listed.
  const shown: ViewId = planDate ? "plan" : active;
  const { navigation, unsaved } = useDashboardNavigation(active, sectionParam, role);
  useDocumentTitle(planDate ? t("seating.title") : viewLabel(active), open.venue?.name);

  const mainRef = useRef<HTMLElement>(null);

  return (
    <NavigationProvider value={navigation}>
      {/* Clipped sideways: while the sidebar narrows, the screen slides in from where it stood and is not scrolled to. */}
      <div className="flex min-h-dvh overflow-x-clip">
        <SkipLink onSkip={() => mainRef.current?.focus()} />
        <Sidebar active={shown} onSelect={(view) => navigation.goTo(view)} role={role} />
        <MobileNav
          open={navOpen}
          onOpenChange={setNavOpen}
          active={active}
          onSelect={(view) => navigation.goTo(view)}
          role={role}
        />
        <BesideSidebar className="flex min-w-0 flex-1 flex-col">
          <ServerBanner />
          <Topbar name={session?.user.name} email={session?.user.email} />
          <main
            ref={mainRef}
            id="main-content"
            tabIndex={-1}
            // Below `lg` the bottom bar covers the foot of the page, so the content ends above it.
            className="flex-1 p-4 pb-28 outline-none sm:p-6 sm:pb-28 lg:p-8 print:p-0"
          >
            <DashboardContent open={open} active={active} planDate={planDate} />
          </main>
        </BesideSidebar>
        <BottomNav
          active={shown}
          onSelect={(view) => navigation.goTo(view)}
          onAdd={openVenueId && role && role !== "read" ? () => setAdding(true) : undefined}
          planning={role !== "read"}
          onMore={() => setNavOpen(true)}
        />
        {openVenueId && <QuickAdd venueId={openVenueId} timezone={timezone} open={adding} onOpenChange={setAdding} />}
        <LeaveSettingsDialog unsaved={unsaved} />
        <SavedPlanDialog />
        <UndoPlanDialog />
        <LazyAssistantDock />
      </div>
    </NavigationProvider>
  );
}

/** The question before leaving Settings with something typed that is not saved. */
function LeaveSettingsDialog({ unsaved }: { unsaved: { asking: boolean; leave: () => void; stay: () => void } }) {
  const t = useT();
  return (
    <ConfirmDialog
      open={unsaved.asking}
      title={t("setup.unsaved.title")}
      description={t("setup.unsaved.body")}
      confirmLabel={t("setup.unsaved.leave")}
      keepLabel={t("setup.unsaved.keep")}
      onConfirm={unsaved.leave}
      onClose={unsaved.stay}
    />
  );
}

/** The screen a person may open: the team is for admins, and a seating plan for anyone who can change it. */
function redirected(view: ViewId, role: Role | undefined): ViewId {
  if (view === "team" && role && role !== "admin") return "floor";
  if (view === "plan" && role === "read") return "floor";
  return view;
}

/** The screen and the restaurant in the title of the page, in the language picked, back to the plain name on the way out. */
function useDocumentTitle(screenLabel: string, venueName: string | undefined) {
  useEffect(() => {
    document.title = [screenLabel, venueName, "OpenCovers"].filter(Boolean).join(" · ");
    return () => {
      document.title = "OpenCovers";
    };
  }, [screenLabel, venueName]);
}

/**
 * The first thing the keyboard reaches: it moves the focus to the main content. A button, not a link to
 * `#main-content`: a link to a fragment would change the address, which the invitation link also uses.
 */
function SkipLink({ onSkip }: { onSkip: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onSkip}
      className="sr-only z-50 rounded-md bg-primary text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:px-4 focus:py-2 focus:shadow-lg"
    >
      {t("layout.skipToContent")}
    </button>
  );
}
