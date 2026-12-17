import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n";
import type { VenueConfig } from "@/lib/api";
import { ConfigGate } from "./config-gate";
import { SaveBar, SettingsCard, StatusPanel } from "./form-parts";
import { useSaveConfig } from "./use-save-config";
import { useSavedValue } from "./use-saved-value";
import { useUnsavedGuard } from "./use-unsaved-guard";

function OutsideBookingFields({ venueId, config }: { venueId: string; config: VenueConfig }) {
  const t = useT();
  const [noticeAddress, setNoticeAddress] = useState("");

  // The switch saves by itself, so turning it leaves the address being typed alone.
  useSavedValue({ noticeAddress: config.noticeAddress }, (saved) => setNoticeAddress(saved.noticeAddress));
  useUnsavedGuard(noticeAddress !== config.noticeAddress);

  const save = useSaveConfig(venueId, t("setup.outside.saved"));
  // Turning outside bookings on or off is saved at once, alone: the switch never shows a state that is not saved.
  const toggle = useSaveConfig(venueId, t("setup.outside.saved"));
  const enabled = (toggle.isPending ? toggle.variables?.enabled : undefined) ?? config.enabled;

  return (
    <>
      <StatusPanel
        id="enabled"
        label={t("setup.venue.accepting")}
        description={t("setup.venue.acceptingDescription")}
        live={config.enabled}
        checked={enabled}
        onCheckedChange={(next) => toggle.mutate({ enabled: next })}
        disabled={toggle.isPending}
        onLabel={t("setup.status.on")}
      />

      <div className="space-y-2">
        <Label htmlFor="notice-address">{t("setup.venue.noticeAddress")}</Label>
        <Input
          id="notice-address"
          name="noticeAddress"
          type="email"
          placeholder={t("common.emailPlaceholder")}
          aria-describedby="notice-address-help"
          value={noticeAddress}
          onChange={(e) => setNoticeAddress(e.target.value)}
        />
        <p id="notice-address-help" className="text-sm text-muted-foreground">{t("setup.venue.noticeHelp")}</p>
      </div>

      <SaveBar>
        <Button onClick={() => save.mutate({ noticeAddress })} pending={save.isPending} pendingLabel={t("common.saving")}>
          {t("setup.outside.save")}
        </Button>
      </SaveBar>
    </>
  );
}

/**
 * Whether booking sites and AI agents may book for guests, and the address their notices go to. It saves only its
 * own two fields; the booking rules and the email settings of the same venue have their own cards.
 */
export function OutsideBookingCard({ venueId, embedded }: { venueId: string; /** Inside a row of Extras, which shows the title. */ embedded?: boolean }) {
  const t = useT();
  return (
    <SettingsCard title={t("setup.venue.reservations")} description={t("setup.venue.reservationsDescription")} embedded={embedded}>
      <ConfigGate venueId={venueId} what={t("setup.venue.loadWhat")}>
        {(config) => <OutsideBookingFields venueId={venueId} config={config} />}
      </ConfigGate>
    </SettingsCard>
  );
}
