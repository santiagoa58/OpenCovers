import type { ComponentProps } from "react";
import { FieldMessage } from "@/components/form-parts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useT } from "@/i18n";
import { PRICE_RANGES, type FormErrors, type PublicProfileForm } from "@/lib/public-profile";
import { Group } from "./form-parts";

type TextKey = Exclude<keyof PublicProfileForm, "publicProfileEnabled">;

interface SectionProps {
  form: PublicProfileForm;
  errors: FormErrors;
  onChange: (form: PublicProfileForm) => void;
}

type ProfileFieldProps = SectionProps &
  Pick<ComponentProps<typeof Input>, "type" | "inputMode" | "maxLength" | "placeholder"> & {
    id: string;
    label: string;
    name: TextKey;
    help?: string;
    className?: string;
  };

/** A text field of the profile, with the error of the check under it. */
function ProfileField({ id, label, name, form, errors, onChange, help, className, ...input }: ProfileFieldProps) {
  const error = errors[name];
  return (
    <div className={className ?? "space-y-2"}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={name}
        {...input}
        value={form[name]}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `pp-${name}-error` : undefined}
        onChange={(e) => onChange({ ...form, [name]: e.target.value })}
      />
      {error ? <FieldMessage id={`pp-${name}-error`}>{error}</FieldMessage> : null}
      {help && <p className="text-sm text-muted-foreground">{help}</p>}
    </div>
  );
}

export function AddressGroup(props: SectionProps) {
  const t = useT();
  return (
    <Group title={t("publicprofile.address.title")} description={t("publicprofile.address.description")}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <ProfileField {...props} id="pp-street" name="street" label={t("publicprofile.label.street")} placeholder={t("publicprofile.street.placeholder")} className="space-y-2 sm:col-span-2" />
        <ProfileField {...props} id="pp-locality" name="locality" label={t("publicprofile.label.locality")} placeholder={t("publicprofile.locality.placeholder")} />
        <ProfileField {...props} id="pp-postal" name="postalCode" label={t("publicprofile.label.postalCode")} placeholder={t("publicprofile.postalCode.placeholder")} />
        <ProfileField {...props} id="pp-region" name="region" label={t("publicprofile.label.region")} placeholder={t("publicprofile.region.placeholder")} />
        <ProfileField {...props} id="pp-country" name="country" label={t("publicprofile.label.country")} placeholder={t("publicprofile.country.placeholder")} maxLength={2} help={t("publicprofile.country.help")} />
      </div>
    </Group>
  );
}

function PriceRangeField({ form, onChange }: Pick<SectionProps, "form" | "onChange">) {
  const t = useT();
  return (
    <div className="space-y-2">
      <Label htmlFor="pp-price">{t("publicprofile.label.price")}</Label>
      <NativeSelect id="pp-price" value={form.priceRange} onChange={(e) => onChange({ ...form, priceRange: e.target.value })}>
        <option value="">{t("publicprofile.price.none")}</option>
        {PRICE_RANGES.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

export function ContactGroup(props: SectionProps) {
  const t = useT();
  return (
    <Group title={t("publicprofile.contact.title")} description={t("publicprofile.contact.description")}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <ProfileField {...props} id="pp-phone" name="phone" type="tel" label={t("publicprofile.label.phone")} placeholder={t("publicprofile.phone.placeholder")} />
        <ProfileField {...props} id="pp-cuisine" name="cuisine" label={t("publicprofile.label.cuisine")} placeholder={t("publicprofile.cuisine.placeholder")} />
        <ProfileField
          {...props}
          id="pp-website"
          name="websiteUrl"
          type="url"
          label={t("publicprofile.label.website")}
          placeholder="https://example.com/" // i18n-ok
        />
        <ProfileField {...props} id="pp-booking" name="bookingUrl" type="url" label={t("publicprofile.label.booking")} placeholder={t("publicprofile.booking.placeholder")} />
        <PriceRangeField form={props.form} onChange={props.onChange} />
      </div>
    </Group>
  );
}

export function LocationGroup(props: SectionProps) {
  const t = useT();
  return (
    <Group title={t("publicprofile.location.title")} description={t("publicprofile.location.description")}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <ProfileField {...props} id="pp-lat" name="latitude" type="text" inputMode="decimal" label={t("publicprofile.label.latitude")} placeholder={t("publicprofile.latitude.placeholder")} />
        <ProfileField {...props} id="pp-lon" name="longitude" type="text" inputMode="decimal" label={t("publicprofile.label.longitude")} placeholder={t("publicprofile.longitude.placeholder")} />
      </div>
    </Group>
  );
}
