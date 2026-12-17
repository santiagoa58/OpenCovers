import type { PillTone } from "@/components/pill";
import { useOnlineBooking } from "@/hooks/use-online-booking";
import { usePublicProfile } from "@/hooks/use-public-profile";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { useVenueKeys } from "@/hooks/use-venue-keys";
import { useT, type Translate } from "@/i18n";
import type { SettingsExtra } from "@/lib/settings-section";

export interface ExtraStatus {
  tone: PillTone;
  label: string;
}

function onOff(on: boolean | undefined, onLabel: string, offLabel: string): ExtraStatus | null {
  if (on === undefined) return null;
  return on ? { tone: "success", label: onLabel } : { tone: "muted", label: offLabel };
}

function keysStatus(count: number | undefined, t: Translate): ExtraStatus | null {
  if (count === undefined) return null;
  if (count === 0) return { tone: "muted", label: t("setup.extras.noKeys") };
  return { tone: "info", label: t("setup.extras.keys", { count }) };
}

/** Whether each extra is on, read from what is saved. Null while that is still loading. */
export function useExtrasStatus(venueId: string): Record<SettingsExtra, ExtraStatus | null> {
  const t = useT();
  const { data: online } = useOnlineBooking(venueId);
  const { data: config } = useVenueConfig(venueId);
  const { data: profile } = usePublicProfile(venueId);
  const { data: keys } = useVenueKeys(venueId);
  const on = t("setup.status.on");
  const off = t("setup.status.off");
  return {
    // The booking page's own words for on and off, which in Spanish agree with "página".
    online: onOff(online?.enabled, t("onlinebooking.live"), t("onlinebooking.off")),
    email: onOff(config?.notificationsEnabled, on, off),
    profile: onOff(profile?.publicProfileEnabled, on, off),
    outside: onOff(config?.enabled, on, off),
    developers: keysStatus(keys?.keys.length, t),
  };
}
