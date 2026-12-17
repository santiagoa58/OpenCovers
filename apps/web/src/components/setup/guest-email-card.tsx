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

function GuestEmailFields({ venueId, config }: { venueId: string; config: VenueConfig }) {
  const t = useT();
  const [fromEmail, setFromEmail] = useState("");
  const [resendApiKey, setResendApiKey] = useState("");

  // The switch saves by itself, so turning it leaves what is being typed alone.
  useSavedValue({ fromEmail: config.fromEmail }, (saved) => setFromEmail(saved.fromEmail));
  useUnsavedGuard(fromEmail !== config.fromEmail || resendApiKey !== "");

  const save = useSaveConfig(venueId, t("setup.email.saved"), () => setResendApiKey(""));
  // Turning the emails on or off is saved at once, alone: the switch never shows a state that is not saved.
  const toggle = useSaveConfig(venueId, t("setup.email.saved"));
  const notificationsEnabled =
    (toggle.isPending ? toggle.variables?.notificationsEnabled : undefined) ?? config.notificationsEnabled;

  return (
    <>
      <StatusPanel
        id="notifications"
        label={t("setup.venue.confirmations")}
        description={t("setup.venue.confirmationsDescription")}
        live={config.notificationsEnabled}
        checked={notificationsEnabled}
        onCheckedChange={(next) => toggle.mutate({ notificationsEnabled: next })}
        disabled={toggle.isPending}
        onLabel={t("setup.status.on")}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="from-email">{t("setup.venue.fromAddress")}</Label>
          <Input
            id="from-email"
            name="fromEmail"
            type="email"
            placeholder={t("setup.venue.fromAddressPlaceholder")}
            value={fromEmail}
            onChange={(e) => setFromEmail(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="resend-key">{t("setup.venue.resendKey")}</Label>
          <Input
            id="resend-key"
            name="resendApiKey"
            spellCheck={false}
            type="password"
            autoComplete="off"
            placeholder={config.resendConfigured ? t("setup.venue.resendConfigured") : "re_..."} // i18n-ok
            aria-describedby="resend-key-help"
            value={resendApiKey}
            onChange={(e) => setResendApiKey(e.target.value)}
          />
          <p id="resend-key-help" className="text-sm text-muted-foreground">{t("setup.venue.resendHelp")}</p>
        </div>
      </div>

      <SaveBar>
        <Button
          onClick={() =>
            // The key is never shown back, so an empty field means "keep the one that is saved".
            save.mutate({ fromEmail, resendApiKey: resendApiKey !== "" ? resendApiKey : undefined })
          }
          pending={save.isPending}
          pendingLabel={t("common.saving")}
        >
          {t("setup.email.save")}
        </Button>
      </SaveBar>
    </>
  );
}

/**
 * Emails to guests: on or off, the address they come from and the venue's own Resend key. It saves only its own
 * fields; the booking rules and the outside bookings of the same venue have their own cards.
 */
export function GuestEmailCard({ venueId, embedded }: { venueId: string; /** Inside a row of Extras, which shows the title. */ embedded?: boolean }) {
  const t = useT();
  return (
    <SettingsCard title={t("setup.venue.email")} description={t("setup.venue.emailDescription")} embedded={embedded}>
      <ConfigGate venueId={venueId} what={t("setup.venue.loadWhat")}>
        {(config) => <GuestEmailFields venueId={venueId} config={config} />}
      </ConfigGate>
    </SettingsCard>
  );
}
