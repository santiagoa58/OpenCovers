import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CopyIcon } from "lucide-react";
import { toast } from "@/lib/toast";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Group, SaveBar, SettingsCard, StatusPanel } from "./form-parts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/i18n";
import { usePublicProfile } from "@/hooks/use-public-profile";
import { api } from "@/lib/api";
import { errorMessage, isApiError } from "@/lib/error-message";
import {
  PRICE_RANGES,
  jsonLdUrl,
  missingForPublishing,
  parseForm,
  toForm,
  type FormErrors,
  type PublicProfile,
  type PublicProfileForm,
} from "@/lib/public-profile";
import { FieldMessage } from "@/components/form-parts";

const EMPTY_FORM: PublicProfileForm = {
  publicProfileEnabled: false,
  street: "",
  locality: "",
  postalCode: "",
  region: "",
  country: "",
  phone: "",
  websiteUrl: "",
  bookingUrl: "",
  cuisine: "",
  priceRange: "",
  latitude: "",
  longitude: "",
};

type TextKey = Exclude<keyof PublicProfileForm, "publicProfileEnabled">;

export function PublicProfileCard({ venueId, embedded }: { venueId: string; /** Inside a row of Extras, which shows the title. */ embedded?: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error: loadError, isRefetching, refetch } = usePublicProfile(venueId);
  const [form, setForm] = useState<PublicProfileForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [incomplete, setIncomplete] = useState<string[] | null>(null);

  useEffect(() => {
    if (data) {
      setForm(toForm(data));
      setErrors({});
      setIncomplete(null);
    }
  }, [data]);

  const save = useMutation({
    mutationFn: (update: Partial<PublicProfile>) => api.setPublicProfile(venueId, update),
    onSuccess: (profile) => {
      queryClient.setQueryData(["public-profile", venueId], profile);
      setIncomplete(null);
      toast.success(t("publicprofile.saved"));
    },
    onError: (err) => {
      if (isApiError(err, "public_profile_incomplete")) {
        const missing = missingForPublishing(form);
        const latLon = (form.latitude.trim() === "") !== (form.longitude.trim() === "");
        const items = [...missing];
        if (latLon) items.push(t("publicprofile.missing.latLon"));
        if (items.length === 0) items.push(t("publicprofile.missing.venueName"));
        setIncomplete(items);
        return;
      }
      toast.error(
        isApiError(err, "forbidden")
          ? t("publicprofile.forbidden")
          : errorMessage(err, t("publicprofile.saveFailed")),
      );
    },
  });

  function submit() {
    if (!data) return;
    const result = parseForm(form, data);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setIncomplete(null);
    if (Object.keys(result.update).length === 0) {
      toast.info(t("publicprofile.nothingToSave"));
      return;
    }
    save.mutate(result.update);
  }

  function text(key: TextKey) {
    return {
      value: form[key],
      "aria-invalid": errors[key] ? true : undefined,
      "aria-describedby": errors[key] ? `pp-${key}-error` : undefined,
      onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
    };
  }

  function error(key: TextKey) {
    return errors[key] ? (
      <FieldMessage id={`pp-${key}-error`}>{errors[key]}</FieldMessage>
    ) : null;
  }

  const url = jsonLdUrl(window.location.origin, venueId);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t("publicprofile.url.copied"));
    } catch {
      toast.error(t("publicprofile.url.copyFailed"));
    }
  }

  return (
    <SettingsCard title={t("publicprofile.title")} description={t("publicprofile.description")} embedded={embedded}>
        {isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : isError && !data ? (
          <LoadError compact what={t("publicprofile.loadWhat")} error={loadError} retrying={isRefetching} onRetry={() => void refetch()} />
        ) : (
          <>
            <StatusPanel
              id="pp-enabled"
              label={t("publicprofile.enabled.label")}
              description={t("publicprofile.enabled.help")}
              live={data?.publicProfileEnabled ?? false}
              checked={form.publicProfileEnabled}
              onCheckedChange={(v) => setForm({ ...form, publicProfileEnabled: v })}
              onLabel={t("publicprofile.published")}
            />

            {incomplete && (
              <InlineAlert>{t("publicprofile.incomplete", { items: incomplete.join(", ") })}</InlineAlert>
            )}

            <Group title={t("publicprofile.address.title")} description={t("publicprofile.address.description")}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="pp-street">{t("publicprofile.label.street")}</Label>
                  <Input
                    id="pp-street"
                    placeholder={t("publicprofile.street.placeholder")}
                    {...text("street")}
                  />
                  {error("street")}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pp-locality">{t("publicprofile.label.locality")}</Label>
                  <Input
                    id="pp-locality"
                    placeholder={t("publicprofile.locality.placeholder")}
                    {...text("locality")}
                  />
                  {error("locality")}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pp-postal">{t("publicprofile.label.postalCode")}</Label>
                  <Input id="pp-postal" placeholder={t("publicprofile.postalCode.placeholder")} {...text("postalCode")} />
                  {error("postalCode")}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pp-region">{t("publicprofile.label.region")}</Label>
                  <Input
                    id="pp-region"
                    placeholder={t("publicprofile.region.placeholder")}
                    {...text("region")}
                  />
                  {error("region")}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pp-country">{t("publicprofile.label.country")}</Label>
                  <Input id="pp-country" placeholder={t("publicprofile.country.placeholder")} maxLength={2} {...text("country")} />
                  {error("country")}
                  <p className="text-sm text-muted-foreground">
                    {t("publicprofile.country.help")}
                  </p>
                </div>
              </div>
            </Group>

            <Group title={t("publicprofile.contact.title")} description={t("publicprofile.contact.description")}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="pp-phone">{t("publicprofile.label.phone")}</Label>
                  <Input id="pp-phone" type="tel" placeholder={t("publicprofile.phone.placeholder")} {...text("phone")} />
                  {error("phone")}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pp-cuisine">{t("publicprofile.label.cuisine")}</Label>
                  <Input id="pp-cuisine" placeholder={t("publicprofile.cuisine.placeholder")} {...text("cuisine")} />
                  {error("cuisine")}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pp-website">{t("publicprofile.label.website")}</Label>
                  <Input
                    id="pp-website"
                    type="url"
                    placeholder="https://example.com/" // i18n-ok
                    {...text("websiteUrl")}
                  />
                  {error("websiteUrl")}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pp-booking">{t("publicprofile.label.booking")}</Label>
                  <Input
                    id="pp-booking"
                    type="url"
                    placeholder={t("publicprofile.booking.placeholder")}
                    {...text("bookingUrl")}
                  />
                  {error("bookingUrl")}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pp-price">{t("publicprofile.label.price")}</Label>
                  <NativeSelect
                    id="pp-price"
                    value={form.priceRange}
                    onChange={(e) => setForm({ ...form, priceRange: e.target.value })}
                  >
                    <option value="">{t("publicprofile.price.none")}</option>
                    {PRICE_RANGES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>
            </Group>

            <Group title={t("publicprofile.location.title")} description={t("publicprofile.location.description")}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="pp-lat">{t("publicprofile.label.latitude")}</Label>
                  <Input
                    id="pp-lat"
                    type="text"
                    inputMode="decimal"
                    placeholder={t("publicprofile.latitude.placeholder")}
                    {...text("latitude")}
                  />
                  {error("latitude")}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="pp-lon">{t("publicprofile.label.longitude")}</Label>
                  <Input
                    id="pp-lon"
                    type="text"
                    inputMode="decimal"
                    placeholder={t("publicprofile.longitude.placeholder")}
                    {...text("longitude")}
                  />
                  {error("longitude")}
                </div>
              </div>
            </Group>
            <p className="text-sm text-muted-foreground">
              {t("publicprofile.clearHelp")}
            </p>

            <div className="space-y-3 border-t pt-6">
              <h3 className="font-display text-lg">{t("publicprofile.preview.title")}</h3>
              <div className="space-y-2">
                <Label htmlFor="pp-url">{t("publicprofile.url.label")}</Label>
                <div className="flex gap-2">
                  <Input id="pp-url" readOnly value={url} className="font-mono" />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={t("publicprofile.url.copyAria")}
                    onClick={() => void copy()}
                  >
                    <CopyIcon className="size-4" />
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">
                  {t("publicprofile.url.help")}
                </p>
              </div>
              <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                <li>{t("publicprofile.note.name")}</li>
                <li>{t("publicprofile.note.hours")}</li>
              </ul>
            </div>

            {/* Last in the card, so it rests under the final field and never over one. */}
            <SaveBar>
              <Button onClick={submit} disabled={save.isPending}>
                {save.isPending ? t("common.saving") : t("publicprofile.saveButton")}
              </Button>
            </SaveBar>
          </>
        )}
    </SettingsCard>
  );
}
