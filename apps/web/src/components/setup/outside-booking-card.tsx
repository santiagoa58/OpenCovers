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

const outsideOf = (config: VenueConfig) => ({ enabled: config.enabled, noticeAddress: config.noticeAddress });

/**
 * Whether booking sites and AI agents may book for guests, and the address their notices go to. It saves only its
 * own two fields; the booking rules and the email settings of the same venue have their own cards.
 */
export function OutsideBookingCard({ venueId, embedded }: { venueId: string; /** Inside a row of Extras, which shows the title. */ embedded?: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, isRefetching, refetch } = useVenueConfig(venueId);
  const [enabled, setEnabled] = useState(false);
  const [noticeAddress, setNoticeAddress] = useState("");

  useSavedValue(data && outsideOf(data), (saved) => {
    setEnabled(saved.enabled);
    setNoticeAddress(saved.noticeAddress);
  });

  const save = useMutation({
    mutationFn: () => api.setConfig(venueId, { enabled, noticeAddress }),
    onSuccess: (config) => {
      queryClient.setQueryData(["config", venueId], config);
      toast.success(t("setup.outside.saved"));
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
    <SettingsCard title={t("setup.venue.reservations")} description={t("setup.venue.reservationsDescription")} embedded={embedded}>
      {isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : isError && !data ? (
        <LoadError compact what={t("setup.venue.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />
      ) : (
        <>
          <StatusPanel
            id="enabled"
            label={t("setup.venue.accepting")}
            description={t("setup.venue.acceptingDescription")}
            live={data?.enabled ?? false}
            checked={enabled}
            onCheckedChange={setEnabled}
            onLabel={t("setup.status.on")}
          />

          <div className="space-y-2">
            <Label htmlFor="notice-address">{t("setup.venue.noticeAddress")}</Label>
            <Input
              id="notice-address"
              type="email"
              placeholder={t("common.emailPlaceholder")}
              aria-describedby="notice-address-help"
              value={noticeAddress}
              onChange={(e) => setNoticeAddress(e.target.value)}
            />
            <p id="notice-address-help" className="text-sm text-muted-foreground">{t("setup.venue.noticeHelp")}</p>
          </div>

          <SaveBar>
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              {save.isPending ? t("common.saving") : t("setup.outside.save")}
            </Button>
          </SaveBar>
        </>
      )}
    </SettingsCard>
  );
}
