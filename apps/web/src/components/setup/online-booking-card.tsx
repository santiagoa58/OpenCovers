import { useState } from "react";
import { SaveBar, SettingsCard, StatusPanel } from "./form-parts";
import { Button } from "@/components/ui/button";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n";
import { useOnlineBooking } from "@/hooks/use-online-booking";
import { useServices } from "@/hooks/use-services";
import type { OnlineBooking } from "@/lib/online-booking";
import { OnlineBookingThemeEditor } from "./online-booking-theme-editor";
import { OnlineBookingEmbed } from "./online-booking-embed";
import { OnlineBookingAvailabilityFields } from "./online-booking-availability-fields";
import { OnlineBookingGuestFields } from "./online-booking-guest-fields";
import { OnlineBookingIncomplete } from "./online-booking-incomplete";
import { RotateKeyDialog } from "./rotate-key-dialog";
import { useOnlineBookingForm } from "./use-online-booking-form";
import { useTableZones } from "./use-table-zones";

function OnlineBookingForm({ venueId, data }: { venueId: string; data: OnlineBooking }) {
  const t = useT();
  const serviceNames = (useServices(venueId).data?.services ?? []).map((s) => s.name);
  const { zones, ready } = useTableZones(venueId);
  const { form, setForm, errors, incomplete, lowContrast, lowContrastDark, saving, submit, setTheme, enabled, switching, setEnabled } =
    useOnlineBookingForm(venueId, data, serviceNames);
  const [host, setHost] = useState(window.location.origin);
  const [followDark, setFollowDark] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);

  return (
    <>
      <StatusPanel
        id="ob-enabled"
        label={t("onlinebooking.enabled.label")}
        description={t("onlinebooking.enabled.help")}
        live={data.enabled}
        checked={enabled}
        onCheckedChange={setEnabled}
        disabled={switching}
        onLabel={t("onlinebooking.live")}
        offLabel={t("onlinebooking.off")}
      />

      {incomplete && <OnlineBookingIncomplete venueId={venueId} form={form} />}

      <OnlineBookingAvailabilityFields form={form} errors={errors} serviceNames={serviceNames} onChange={setForm} />
      <OnlineBookingGuestFields form={form} errors={errors} tableZones={zones} zonesReady={ready} onChange={setForm} />

      <OnlineBookingThemeEditor
        theme={form.theme}
        errors={errors}
        lowContrast={lowContrast}
        lowContrastDark={lowContrastDark}
        onThemeChange={setTheme}
      />

      <OnlineBookingEmbed
        bookingKey={data.bookingKey}
        enabled={data.enabled}
        host={host}
        followDark={followDark}
        locale={data.locale}
        onHostChange={setHost}
        onFollowDarkChange={setFollowDark}
        onRotate={() => setConfirmRotate(true)}
      />

      <SaveBar hint={t("onlinebooking.saveHint")}>
        <Button onClick={submit} pending={saving} pendingLabel={t("common.saving")}>
          {t("onlinebooking.saveButton")}
        </Button>
      </SaveBar>

      <RotateKeyDialog venueId={venueId} open={confirmRotate} onOpenChange={setConfirmRotate} />
    </>
  );
}

/** The online booking form once its settings have loaded, or what stands in for it until they have. */
function OnlineBookingBody({ venueId }: { venueId: string }) {
  const t = useT();
  const { data, isPending, error, isRefetching, refetch } = useOnlineBooking(venueId);
  if (data) return <OnlineBookingForm venueId={venueId} data={data} />;
  if (isPending) return <Skeleton className="h-24 w-full" />;
  return <LoadError compact what={t("onlinebooking.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />;
}

export function OnlineBookingCard({ venueId, embedded }: { venueId: string; /** Inside a row of Extras, which shows the title. */ embedded?: boolean }) {
  const t = useT();
  return (
    <SettingsCard title={t("onlinebooking.title")} description={t("onlinebooking.description")} embedded={embedded}>
      <OnlineBookingBody venueId={venueId} />
    </SettingsCard>
  );
}
