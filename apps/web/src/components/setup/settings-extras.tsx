import { useState, type ComponentType } from "react";
import { Card } from "@/components/ui/card";
import { useT } from "@/i18n";
import { SETTINGS_EXTRAS, type SettingsExtra } from "@/lib/settings-section";
import { ApiKeysCard } from "./api-keys-card";
import { ExtraRow } from "./extra-row";
import { GuestEmailCard } from "./guest-email-card";
import { OnlineBookingCard } from "./online-booking-card";
import { OutsideBookingCard } from "./outside-booking-card";
import { PublicProfileCard } from "./public-profile-card";
import { useExtrasStatus } from "./use-extras-status";

const BODIES: Record<SettingsExtra, ComponentType<{ venueId: string; embedded?: boolean }>> = {
  online: OnlineBookingCard,
  email: GuestEmailCard,
  profile: PublicProfileCard,
  outside: OutsideBookingCard,
  developers: ApiKeysCard,
};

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
  const status = useExtrasStatus(venueId);

  // Rows opened at least once. A row draws its form the first time it opens, not before.
  const [drawn, setDrawn] = useState<readonly SettingsExtra[]>(open);
  const missing = open.filter((id) => !drawn.includes(id));
  if (missing.length > 0) setDrawn([...drawn, ...missing]);

  return (
    <Card className="gap-0 py-0">
      <ul aria-label={t("setup.extras.title")} className="divide-y">
        {SETTINGS_EXTRAS.map((id) => {
          const Body = BODIES[id];
          return (
            <ExtraRow key={id} id={id} isOpen={open.includes(id)} status={status[id]} onToggle={(next) => onToggle(id, next)}>
              {drawn.includes(id) ? <Body venueId={venueId} embedded /> : null}
            </ExtraRow>
          );
        })}
      </ul>
    </Card>
  );
}
