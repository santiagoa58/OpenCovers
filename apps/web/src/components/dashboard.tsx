import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { LoadError } from "@/components/load-error";
import { ServerBanner } from "@/components/server-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { useVenues } from "@/hooks/use-venues";
import { useT } from "@/i18n";
import { useUiStore } from "@/stores/ui-store";
import { setVenueTimezone, todayIso } from "@/lib/date";
import { forgetVenue } from "@/lib/forget";
import { sectionForTarget } from "@/lib/settings-section";
import { useUrlParam, setUrlParams, validDate } from "@/lib/url-state";
import { useSeatingStore } from "@/stores/seating-store";
import { AgendaView } from "./agenda/agenda-view";
import { LazyAssistantDock } from "./assistant/assistant-lazy";
import { AvailabilityView } from "./availability/availability-view";
import { FloorView } from "./floor/floor-view";
import { NavigationProvider, useScrollToSection } from "./layout/navigation";
import { BottomNav } from "./layout/bottom-nav";
import { QuickAdd } from "./layout/quick-add";
import { MobileNav, Sidebar } from "./layout/app-sidebar";
import { viewLabel, type ViewId } from "./layout/nav-items";
import { Topbar } from "./layout/topbar";
import { SeatingPlanView } from "./seating-plan/plan-view";
import { UndoPlanDialog } from "./seating-plan/undo-plan-dialog";
import { SetupView } from "./setup/setup-view";
import { TeamView } from "./team/team-view";
import { EmptyVenues } from "./venue/empty-venues";
import { WaitlistView } from "./waitlist/waitlist-view";

/** A screen that is opened starts at its top, not at the depth the one before it was scrolled to. */
const startAtTop = () => document.scrollingElement?.scrollTo?.(0, 0);

export function Dashboard() {
  const t = useT();
  const { data: session } = authClient.useSession();
  const { data, isPending, isError, error, isRefetching, refetch } = useVenues();
  const venueId = useUiStore((s) => s.venueId);
  const setVenue = useUiStore((s) => s.setVenue);
  const viewParam = useUrlParam("view");
  const sectionParam = useUrlParam("section");
  const views: ViewId[] = ["floor", "agenda", "availability", "waitlist", "setup", "team"];
  const requestedView = views.find((view) => view === viewParam) ?? (sectionParam ? "setup" : "floor");
  const [navOpen, setNavOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [section, setSection] = useState<string | null>(null);

  const venues = data?.venues ?? [];
  // The restaurant this browser remembers may not be one of this person's (someone else used the device, or they
  // were removed from it). No screen is opened on it: the effect below picks one of theirs.
  const venue = venues.find((v) => v.id === venueId);
  const openVenueId = venue?.id ?? null;
  const role = venue?.role;
  const timezone = venue?.timezone;
  // Said while rendering, before any screen below names a day: "today" is the venue's day, not this device's.
  setVenueTimezone(timezone);
  useEffect(() => () => setVenueTimezone(undefined), []);
  // Unfinished plans whose day is over by the venue's clock, or that nobody came back to, are not kept on the device.
  const today = todayIso();
  useEffect(() => {
    if (timezone && openVenueId) useSeatingStore.getState().sweep(openVenueId, today);
  }, [timezone, openVenueId, today]);
  // The seating plan of a day opens over the screen it was opened from, which is there again when it closes.
  const planParam = useUrlParam("plan");
  const planDate = validDate(planParam) && role && role !== "read" && planParam >= todayIso() ? planParam : null;
  useEffect(() => {
    if (planDate) startAtTop();
  }, [planDate]);
  const active: ViewId = requestedView === "team" && role && role !== "admin" ? "floor" : requestedView;

  useEffect(() => {
    if (
      venues.length > 0 &&
      (!venueId || !venues.some((v) => v.id === venueId))
    ) {
      setVenue(venues[0].id);
    }
  }, [venues, venueId, setVenue]);

  // Another restaurant was picked: what was read of the one before is dropped, so coming back reads it fresh.
  const queryClient = useQueryClient();
  const lastVenue = useRef(openVenueId);
  useEffect(() => {
    const left = lastVenue.current;
    lastVenue.current = openVenueId;
    if (left && openVenueId && left !== openVenueId) forgetVenue(queryClient, left);
  }, [openVenueId, queryClient]);

  const goTo = useCallback((view: ViewId, to?: string) => {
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
    });
  }, [active, sectionParam]);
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
  const navigation = useMemo(() => ({ goTo, openFreeTimes, role }), [goTo, openFreeTimes, role]);

  const sectionDone = useCallback(() => setSection(null), []);
  useScrollToSection(section, sectionDone);

  // The translated label changes with the selected locale, so update the document title on language switches.
  const venueName = venue?.name;
  const screenLabel = planDate ? t("seating.title") : viewLabel(active);
  useEffect(() => {
    document.title = [screenLabel, venueName, "OpenCovers"].filter(Boolean).join(" · ");
    return () => {
      document.title = "OpenCovers";
    };
  }, [screenLabel, venueName]);

  const mainRef = useRef<HTMLElement>(null);

  return (
    <NavigationProvider value={navigation}>
      <div className="flex min-h-dvh">
        {/* biome-ignore lint/a11y/useValidAnchor: Skip link deliberately focuses the landmark without mutating the URL fragment used by invitations. */}
        <a
          href="#main-content"
          onClick={(e) => {
            // A link to a fragment would change the address, which the invitation link also uses.
            e.preventDefault();
            mainRef.current?.focus();
          }}
          className="sr-only z-50 rounded-md bg-primary text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:px-4 focus:py-2 focus:shadow-lg"
        >
          {t("layout.skipToContent")}
        </a>
        <Sidebar active={active} onSelect={(view) => goTo(view)} role={role} />
        <MobileNav
          open={navOpen}
          onOpenChange={setNavOpen}
          active={active}
          onSelect={(view) => goTo(view)}
          role={role}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <ServerBanner />
          <Topbar email={session?.user.email} />
          <main
            ref={mainRef}
            id="main-content"
            tabIndex={-1}
            // Below `lg` the bottom bar covers the foot of the page, so the content ends above it.
            className="flex-1 p-4 pb-28 outline-none sm:p-6 sm:pb-28 lg:p-8 print:p-0"
          >
            {isPending ? (
              <div className="space-y-4">
                <Skeleton className="h-9 w-56" />
                <Skeleton className="h-64 w-full" />
              </div>
            ) : isError && !data ? (
              <LoadError title={t("layout.dashboard.loadVenues")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />
            ) : venues.length === 0 ? (
              <EmptyVenues />
            ) : openVenueId ? (
              // Keyed by screen, so each one arrives with the same short rise instead of snapping in. Keyed by
              // restaurant too: what a screen had selected, typed or opened belongs to the restaurant it was for.
              <div key={`${openVenueId}:${planDate ?? active}`} className="animate-in fade-in-0 slide-in-from-bottom-1 duration-300 ease-out">
                {planDate && <SeatingPlanView venueId={openVenueId} date={planDate} />}
                {!planDate && active === "agenda" && <AgendaView venueId={openVenueId} />}
                {!planDate && active === "floor" && <FloorView venueId={openVenueId} timezone={timezone} />}
                {!planDate && active === "availability" && <AvailabilityView venueId={openVenueId} timezone={timezone} />}
                {!planDate && active === "waitlist" && <WaitlistView venueId={openVenueId} />}
                {!planDate && active === "team" && role === "admin" && <TeamView venueId={openVenueId} />}
                {!planDate && active === "setup" && <SetupView venueId={openVenueId} role={role} />}
              </div>
            ) : null}
          </main>
        </div>
        <BottomNav
          active={active}
          onSelect={(view) => goTo(view)}
          onAdd={openVenueId && role && role !== "read" ? () => setAdding(true) : undefined}
          onMore={() => setNavOpen(true)}
        />
        {openVenueId && <QuickAdd venueId={openVenueId} timezone={timezone} open={adding} onOpenChange={setAdding} />}
        <UndoPlanDialog />
        <LazyAssistantDock />
      </div>
    </NavigationProvider>
  );
}
