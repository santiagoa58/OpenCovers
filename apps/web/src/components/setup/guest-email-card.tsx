import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { useT } from "@/i18n";
import { api, type VenueConfig } from "@/lib/api";
import { errorMessage, isApiError } from "@/lib/error-message";
import { SaveBar, SettingsCard, StatusPanel, useSavedValue } from "./form-parts";

const emailOf = (config: VenueConfig) => ({
  notificationsEnabled: config.notificationsEnabled,
  fromEmail: config.fromEmail,
  resendConfigured: config.resendConfigured,
});

/**
 * Emails to guests: on or off, the address they come from and the venue's own Resend key. It saves only its own
 * fields; the booking rules and the outside bookings of the same venue have their own cards.
 */
export function GuestEmailCard({ venueId, embedded }: { venueId: string; /** Inside a row of Extras, which shows the title. */ embedded?: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, isRefetching, refetch } = useVenueConfig(venueId);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [fromEmail, setFromEmail] = useState("");
  const [resendApiKey, setResendApiKey] = useState("");

  useSavedValue(data && emailOf(data), (saved) => {
    setNotificationsEnabled(saved.notificationsEnabled);
    setFromEmail(saved.fromEmail);
    setResendApiKey("");
  });

  const save = useMutation({
    mutationFn: () =>
      api.setConfig(venueId, {
        notificationsEnabled,
        fromEmail,
        // The key is never shown back, so an empty field means "keep the one that is saved".
        resendApiKey: resendApiKey !== "" ? resendApiKey : undefined,
      }),
    onSuccess: (config) => {
      queryClient.setQueryData(["config", venueId], config);
      setResendApiKey("");
      toast.success(t("setup.email.saved"));
    },
    onError: (err) => {
      toast.error(
        isApiError(err, "forbidden")
          ? t("setup.venue.forbidden")
          : errorMessage(err, t("setup.venue.saveFailed")),
      );
    },
  });

  return (
    <SettingsCard title={t("setup.venue.email")} description={t("setup.venue.emailDescription")} embedded={embedded}>
      {isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : isError && !data ? (
        <LoadError compact what={t("setup.venue.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />
      ) : (
        <>
          <StatusPanel
            id="notifications"
            label={t("setup.venue.confirmations")}
            description={t("setup.venue.confirmationsDescription")}
            live={data?.notificationsEnabled ?? false}
            checked={notificationsEnabled}
            onCheckedChange={setNotificationsEnabled}
            onLabel={t("setup.status.on")}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="from-email">{t("setup.venue.fromAddress")}</Label>
              <Input
                id="from-email"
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
                type="password"
                autoComplete="off"
                placeholder={data?.resendConfigured ? t("setup.venue.resendConfigured") : "re_..."} // i18n-ok
                aria-describedby="resend-key-help"
                value={resendApiKey}
                onChange={(e) => setResendApiKey(e.target.value)}
              />
              <p id="resend-key-help" className="text-sm text-muted-foreground">{t("setup.venue.resendHelp")}</p>
            </div>
          </div>

          <SaveBar>
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              {save.isPending ? t("common.saving") : t("setup.email.save")}
            </Button>
          </SaveBar>
        </>
      )}
    </SettingsCard>
  );
}
