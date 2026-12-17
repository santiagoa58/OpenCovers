import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { SaveBar, SettingsCard, StatusPanel } from "./form-parts";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n";
import { usePublicProfile } from "@/hooks/use-public-profile";
import type { PublicProfile } from "@/lib/public-profile";
import { AddressGroup, ContactGroup, LocationGroup } from "./public-profile-fields";
import { PublicProfileUrl } from "./public-profile-url";
import { usePublicProfileForm } from "./use-public-profile-form";

function PublicProfileForm({ venueId, data }: { venueId: string; data: PublicProfile }) {
  const t = useT();
  const { form, setForm, errors, incomplete, saving, submit, published, switching, setPublished } = usePublicProfileForm(venueId, data);
  return (
    <>
      <StatusPanel
        id="pp-enabled"
        label={t("publicprofile.enabled.label")}
        description={t("publicprofile.enabled.help")}
        live={data.publicProfileEnabled}
        checked={published}
        onCheckedChange={setPublished}
        disabled={switching}
        onLabel={t("publicprofile.published")}
      />

      {incomplete && <InlineAlert>{t("publicprofile.incomplete", { items: incomplete.join(", ") })}</InlineAlert>}

      <AddressGroup form={form} errors={errors} onChange={setForm} />
      <ContactGroup form={form} errors={errors} onChange={setForm} />
      <LocationGroup form={form} errors={errors} onChange={setForm} />
      <p className="text-sm text-muted-foreground">{t("publicprofile.clearHelp")}</p>

      <PublicProfileUrl venueId={venueId} />

      {/* Last in the card, so it rests under the final field and never over one. */}
      <SaveBar>
        <Button onClick={submit} pending={saving} pendingLabel={t("common.saving")}>
          {t("publicprofile.saveButton")}
        </Button>
      </SaveBar>
    </>
  );
}

/** The profile form once its data has loaded, or what stands in for it until then. */
function PublicProfileBody({ venueId }: { venueId: string }) {
  const t = useT();
  const { data, isPending, error, isRefetching, refetch } = usePublicProfile(venueId);
  if (data) return <PublicProfileForm venueId={venueId} data={data} />;
  if (isPending) return <Skeleton className="h-24 w-full" />;
  return <LoadError compact what={t("publicprofile.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />;
}

export function PublicProfileCard({ venueId, embedded }: { venueId: string; /** Inside a row of Extras, which shows the title. */ embedded?: boolean }) {
  const t = useT();
  return (
    <SettingsCard title={t("publicprofile.title")} description={t("publicprofile.description")} embedded={embedded}>
      <PublicProfileBody venueId={venueId} />
    </SettingsCard>
  );
}
