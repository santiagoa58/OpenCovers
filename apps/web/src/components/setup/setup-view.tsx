import type { ReactNode } from "react";
import { cn } from "cn";
import { useT } from "@/i18n";
import { canEditSetup } from "@/components/layout/navigation";
import { LayoutList } from "@/components/layouts/layout-list";
import { PageHeader } from "@/components/layout/page-header";
import { Tabs } from "@/components/ui/tabs";
import type { Role } from "@/lib/api";
import type { SettingsTab } from "@/lib/settings-section";
import { BookingPolicyCard } from "./booking-policy-card";
import { FloorEditor } from "./floor-editor";
import { AppearanceSettings } from "./appearance-settings";
import { ANCHOR } from "./form-anchor";
import { SectionTabs } from "./section-tabs";
import { SettingsSection } from "./section-panel";
import { SettingsExtras } from "./settings-extras";
import { SETTINGS_INDEX } from "./settings-index";
import { SettingsSearch } from "./settings-search";
import { KEEP_MOUNTED, SECTIONS } from "./settings-sections";
import { ServicesSection } from "./services-section";
import { TablesSection } from "./tables-section";
import { useSettingsNavigation } from "./use-settings-navigation";
import { VenueIdentity } from "./venue-identity";
import { VenueSettings } from "./venue-settings";

function RoomSection({ venueId, role }: { venueId: string; role?: Role }) {
  const t = useT();
  // The engine refuses a table, a service or a layout from anyone but an admin, so the others get the lists to read.
  const canEdit = canEditSetup(role);
  return (
    <>
      {/* The two things a new venue needs first, tables and opening hours, come one after the other. The
          plan they are arranged on is a long editor, so it comes after both. */}
      {!canEdit && <p className="text-sm text-muted-foreground">{t("setup.room.adminOnly")}</p>}
      <TablesSection venueId={venueId} canEdit={canEdit} />
      <ServicesSection venueId={venueId} canEdit={canEdit} />
      <div id="settings-floor" className={cn("rounded-xl", ANCHOR)}>
        <FloorEditor venueId={venueId} readOnly={!canEdit} />
      </div>
      <LayoutList venueId={venueId} readOnly={role === "read"} />
    </>
  );
}

function VenueSection({ venueId, role }: { venueId: string; role?: Role }) {
  return (
    <>
      <BookingPolicyCard venueId={venueId} role={role} />
      <VenueSettings venueId={venueId} role={role} />
      <VenueIdentity venueId={venueId} />
    </>
  );
}

export function SetupView({ venueId, role }: { venueId: string; role?: Role }) {
  const t = useT();
  const isAdmin = role === "admin";
  const sections = SECTIONS.filter((s) => !s.adminOnly || isAdmin);
  const { active, opened, extras, toggleExtra, reveal, select, bar } = useSettingsNavigation(sections);

  const entries = SETTINGS_INDEX.filter((entry) => sections.some((s) => s.id === entry.tab));
  const tabLabel = (tab: SettingsTab) => t(SECTIONS.find((s) => s.id === tab)?.label ?? "setup.title");

  const content = (id: SettingsTab): ReactNode => {
    switch (id) {
      case "room":
        return <RoomSection venueId={venueId} role={role} />;
      case "venue":
        return <VenueSection venueId={venueId} role={role} />;
      case "appearance":
        return (
          <AppearanceSettings
            onOpenBookingPageColor={isAdmin ? () => reveal({ tab: "extras", extra: "online", anchor: "settings-online-color" }) : undefined}
          />
        );
      default:
        return <SettingsExtras venueId={venueId} open={extras} onToggle={toggleExtra} />;
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <PageHeader title={t("setup.title")} description={t("setup.description")} />
        <SettingsSearch entries={entries} tabLabel={tabLabel} onChoose={reveal} />
      </div>
      <Tabs value={active} onValueChange={(id) => {
          const next = sections.find((s) => s.id === id);
          if (next) select(next.id);
        }} className="gap-6">
        <SectionTabs ref={bar} sections={sections} active={active} />
        {sections.map((section) => {
          const isActive = section.id === active;
          const mounted = isActive || (KEEP_MOUNTED.has(section.id) && opened.includes(section.id));
          return mounted ? (
            <SettingsSection key={section.id} section={section} hidden={!isActive}>
              {content(section.id)}
            </SettingsSection>
          ) : null;
        })}
      </Tabs>
    </div>
  );
}
