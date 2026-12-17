import { Group } from "./form-parts";
import { Chip } from "./online-booking-chip";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/i18n";
import type { OnlineBookingForm, FormErrors } from "@/lib/online-booking";
import { FieldMessage } from "@/components/form-parts";

interface SectionProps {
  form: OnlineBookingForm;
  errors: FormErrors;
  onChange: (form: OnlineBookingForm) => void;
}

function ErrorLine({ errors, name }: { errors: FormErrors; name: keyof FormErrors }) {
  if (!errors[name]) return null;
  return <FieldMessage id={`ob-${name}-error`}>{errors[name]}</FieldMessage>;
}

/** Which zones of the floor guests can pick from. With fewer than two there is nothing to choose, and it says so. */
function ZonesField({ form, errors, tableZones, zonesReady, onChange }: SectionProps & { tableZones: string[]; zonesReady: boolean }) {
  const t = useT();
  const zoneOptions = [...tableZones, ...form.publicZones.filter((zone) => !tableZones.includes(zone))];
  const nothingToChoose = zonesReady && tableZones.length < 2 && form.publicZones.length === 0;
  function toggleZone(name: string, on: boolean) {
    onChange({
      ...form,
      publicZones: on ? [...new Set([...form.publicZones, name])] : form.publicZones.filter((value) => value !== name),
    });
  }
  return (
    <fieldset className="space-y-2" disabled={nothingToChoose}>
      <legend className="text-sm font-medium">{t("onlinebooking.zones.legend")}</legend>
      {nothingToChoose ? (
        <p id="ob-zones-help" className="text-sm text-muted-foreground">
          {t("onlinebooking.zones.fewer")}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2" aria-describedby="ob-zones-help">
            {zoneOptions.map((name) => (
              <Chip
                key={name}
                checked={form.publicZones.includes(name)}
                disabled={!zonesReady}
                verbatim
                onChange={(on) => toggleZone(name, on)}
              >
                {name}
                {zonesReady && !tableZones.includes(name) && (
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    ({t("onlinebooking.zones.unused")})
                  </span>
                )}
              </Chip>
            ))}
          </div>
          <p id="ob-zones-help" className="text-sm text-muted-foreground">
            {t("onlinebooking.zones.help")}
          </p>
        </>
      )}
      <ErrorLine errors={errors} name="publicZones" />
    </fieldset>
  );
}

function ServiceNamesSwitch({ form, onChange }: Pick<SectionProps, "form" | "onChange">) {
  const t = useT();
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <Label htmlFor="ob-service-names">{t("onlinebooking.serviceNames.label")}</Label>
        <p className="text-sm text-muted-foreground">{t("onlinebooking.serviceNames.help")}</p>
      </div>
      <Switch
        id="ob-service-names"
        checked={form.showServiceNames}
        onCheckedChange={(v) => onChange({ ...form, showServiceNames: v })}
      />
    </div>
  );
}

function PrivacyGroup({ form, errors, onChange }: SectionProps) {
  const t = useT();
  return (
    <Group title={t("onlinebooking.privacy.title")} description={t("onlinebooking.privacy.description")}>
      <div className="space-y-2">
        <Label htmlFor="ob-privacy-url">{t("onlinebooking.privacy.label")}</Label>
        <Input
          id="ob-privacy-url"
          name="privacyNoticeUrl"
          type="url"
          inputMode="url"
          placeholder={t("onlinebooking.privacy.placeholder")}
          value={form.privacyNoticeUrl}
          aria-invalid={errors.privacyNoticeUrl ? true : undefined}
          aria-describedby={
            errors.privacyNoticeUrl ? "ob-privacy-url-help ob-privacyNoticeUrl-error" : "ob-privacy-url-help"
          }
          onChange={(e) => onChange({ ...form, privacyNoticeUrl: e.target.value })}
        />
        <ErrorLine errors={errors} name="privacyNoticeUrl" />
        <p id="ob-privacy-url-help" className="text-sm text-muted-foreground">
          {t("onlinebooking.privacy.help")}
        </p>
      </div>
    </Group>
  );
}

function EmbeddingGroup({ form, errors, onChange }: SectionProps) {
  const t = useT();
  return (
    <Group title={t("onlinebooking.embedding.title")} description={t("onlinebooking.embedding.description")}>
      <div className="space-y-2">
        <Label htmlFor="ob-origins">{t("onlinebooking.origins.label")}</Label>
        <Textarea
          id="ob-origins"
          rows={3}
          placeholder="https://example.com" // i18n-ok
          value={form.allowedOrigins}
          aria-invalid={errors.allowedOrigins ? true : undefined}
          aria-describedby={errors.allowedOrigins ? "ob-allowedOrigins-error" : undefined}
          onChange={(e) => onChange({ ...form, allowedOrigins: e.target.value })}
        />
        <ErrorLine errors={errors} name="allowedOrigins" />
        <p className="text-sm text-muted-foreground">{t("onlinebooking.origins.help")}</p>
      </div>
    </Group>
  );
}

export function OnlineBookingGuestFields({
  form,
  errors,
  tableZones,
  zonesReady,
  onChange,
}: {
  form: OnlineBookingForm;
  errors: FormErrors;
  tableZones: string[];
  zonesReady: boolean;
  onChange: (form: OnlineBookingForm) => void;
}) {
  const t = useT();
  return (
    <>
      <Group title={t("onlinebooking.guest.title")} description={t("onlinebooking.guest.description")}>
        <ZonesField form={form} errors={errors} tableZones={tableZones} zonesReady={zonesReady} onChange={onChange} />
        <ServiceNamesSwitch form={form} onChange={onChange} />
      </Group>
      <PrivacyGroup form={form} errors={errors} onChange={onChange} />
      <EmbeddingGroup form={form} errors={errors} onChange={onChange} />
    </>
  );
}
