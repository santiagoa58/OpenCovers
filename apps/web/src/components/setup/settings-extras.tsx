import { useState, type ReactNode } from "react";
import { ChevronDownIcon, CodeIcon, GlobeIcon, MailIcon, SearchIcon, WaypointsIcon, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { Pill, type PillTone } from "@/components/pill";
import { Card } from "@/components/ui/card";
import { useOnlineBooking } from "@/hooks/use-online-booking";
import { usePublicProfile } from "@/hooks/use-public-profile";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { useVenueKeys } from "@/hooks/use-venue-keys";
import { useT, type MessageKey } from "@/i18n";
import { SETTINGS_EXTRAS, type SettingsExtra } from "@/lib/settings-section";
import { ApiKeysCard } from "./api-keys-card";
import { ANCHOR } from "./form-parts";
import { GuestEmailCard } from "./guest-email-card";
import { OnlineBookingCard } from "./online-booking-card";
import { OutsideBookingCard } from "./outside-booking-card";
import { PublicProfileCard } from "./public-profile-card";

const ROWS: Record<SettingsExtra, { icon: LucideIcon; title: MessageKey; description: MessageKey }> = {
  online: { icon: GlobeIcon, title: "setup.extras.online.title", description: "setup.extras.online.description" },
  email: { icon: MailIcon, title: "setup.extras.email.title", description: "setup.extras.email.description" },
  profile: { icon: SearchIcon, title: "setup.extras.profile.title", description: "setup.extras.profile.description" },
  outside: { icon: WaypointsIcon, title: "setup.extras.outside.title", description: "setup.extras.outside.description" },
  developers: { icon: CodeIcon, title: "setup.extras.developers.title", description: "setup.extras.developers.description" },
};

interface Status {
  tone: PillTone;
  label: string;
}

/**
 * What a restaurant can turn on when it wants it and otherwise never looks at: the online booking page, emails to
 * guests, the public profile, outside bookings and API keys. Each is one closed row saying what it is for and whether
 * it is on, read from what is saved. A row opens in place. Once opened its form stays on the page, hidden, when the
 * row is closed again, so closing a row by mistake never throws away what was typed in it.
 */
export function SettingsExtras({
  venueId,
  open,
  onToggle,
}: {
  venueId: string;
  open: readonly SettingsExtra[];
  onToggle: (id: SettingsExtra, open: boolean) => void;
}) {
  const t = useT();
  const { data: online } = useOnlineBooking(venueId);
  const { data: config } = useVenueConfig(venueId);
  const { data: profile } = usePublicProfile(venueId);
  const { data: keys } = useVenueKeys(venueId);

  // Rows opened at least once. A row draws its form the first time it opens, not before.
  const [drawn, setDrawn] = useState<readonly SettingsExtra[]>(open);
  const missing = open.filter((id) => !drawn.includes(id));
  if (missing.length > 0) setDrawn([...drawn, ...missing]);

  const onOff = (on: boolean | undefined, onLabel = t("setup.status.on"), offLabel = t("setup.status.off")): Status | null =>
    on === undefined ? null : on ? { tone: "success", label: onLabel } : { tone: "muted", label: offLabel };
  const status: Record<SettingsExtra, Status | null> = {
    // The booking page's own words for on and off, which in Spanish agree with "página".
    online: onOff(online?.enabled, t("onlinebooking.live"), t("onlinebooking.off")),
    email: onOff(config?.notificationsEnabled),
    profile: onOff(profile?.publicProfileEnabled),
    outside: onOff(config?.enabled),
    developers: keys
      ? keys.keys.length > 0
        ? { tone: "info", label: t("setup.extras.keys", { count: keys.keys.length }) }
        : { tone: "muted", label: t("setup.extras.noKeys") }
      : null,
  };
  const body: Record<SettingsExtra, () => ReactNode> = {
    online: () => <OnlineBookingCard venueId={venueId} embedded />,
    email: () => <GuestEmailCard venueId={venueId} embedded />,
    profile: () => <PublicProfileCard venueId={venueId} embedded />,
    outside: () => <OutsideBookingCard venueId={venueId} embedded />,
    developers: () => <ApiKeysCard venueId={venueId} embedded />,
  };

  return (
    <Card className="gap-0 py-0">
      <ul aria-label={t("setup.extras.title")} className="divide-y">
        {SETTINGS_EXTRAS.map((id) => {
          const row = ROWS[id];
          const isOpen = open.includes(id);
          const state = status[id];
          return (
            <li key={id} id={`settings-${id}`} className={cn("first:rounded-t-xl last:rounded-b-xl", ANCHOR)}>
              <h3>
                <button
                  type="button"
                  id={`settings-${id}-toggle`}
                  aria-expanded={isOpen}
                  aria-controls={`settings-${id}-body`}
                  onClick={() => onToggle(id, !isOpen)}
                  className={cn(
                    "flex w-full items-center gap-3 px-6 py-4 text-left transition-colors outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset max-2xs:px-4",
                    "[li:first-child_&]:rounded-t-xl",
                    !isOpen && "[li:last-child_&]:rounded-b-xl",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-full transition-colors max-2xs:hidden",
                      isOpen ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                    )}
                  >
                    <row.icon className="size-4.5" />
                  </span>
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium">{t(row.title)}</span>
                      {state && (
                        <Pill tone={state.tone} dot={state.tone === "success"}>
                          {state.label}
                        </Pill>
                      )}
                    </span>
                    <span className="block text-sm text-muted-foreground">{t(row.description)}</span>
                  </span>
                  <ChevronDownIcon
                    aria-hidden="true"
                    className={cn("size-5 shrink-0 text-muted-foreground transition-transform duration-200", isOpen && "rotate-180")}
                  />
                </button>
              </h3>
              {drawn.includes(id) && (
                // biome-ignore lint/a11y/useSemanticElements: the panel of a disclosure, named by its button; a section element would need the same attributes
                <div
                  id={`settings-${id}-body`}
                  role="region"
                  aria-labelledby={`settings-${id}-toggle`}
                  hidden={!isOpen}
                  className="animate-in px-6 pt-2 pb-6 duration-200 fade-in-0 slide-in-from-top-1 max-2xs:px-4"
                >
                  {body[id]()}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
