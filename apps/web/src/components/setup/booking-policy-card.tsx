import { errorMessage, isApiError } from "@/lib/error-message";
import { useT } from "@/i18n";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ANCHOR } from "./form-anchor";
import { Group, SaveBar } from "./form-parts";
import { useSavedValue } from "./use-saved-value";
import { useUnsavedGuard } from "./use-unsaved-guard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type Role, type VenueConfig } from "@/lib/api";
import {
  MAX_ACTIVE_PER_GUEST_MAX,
  MAX_ADVANCE_DAYS_MAX,
  parseForm,
  toForm,
  type BookingPolicyForm,
  type FormErrors,
} from "@/lib/booking-policy";
import { FieldMessage } from "@/components/form-parts";
import { ClosedDates } from "./closed-dates";
import { ConfigGate } from "./config-gate";

const EMPTY_FORM: BookingPolicyForm = {
  maxAdvanceDays: "",
  maxActivePerGuestPerDay: "",
  blockedDates: "",
};

type LimitKey = "maxAdvanceDays" | "maxActivePerGuestPerDay";

/** One numeric limit: empty means no limit. */
function LimitField({ id, label, name, help, form, errors, disabled, onChange }: {
  id: string;
  label: string;
  name: LimitKey;
  help: string;
  form: BookingPolicyForm;
  errors: FormErrors;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const t = useT();
  const error = errors[name];
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        placeholder={t("setup.policy.noLimit")}
        value={form[name]}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${name}-error` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error ? <FieldMessage id={`${name}-error`}>{error}</FieldMessage> : null}
      <p className="text-sm text-muted-foreground">{help}</p>
    </div>
  );
}

function PolicyLimits({ form, errors, disabled, onChange }: {
  form: BookingPolicyForm;
  errors: FormErrors;
  disabled: boolean;
  onChange: (field: LimitKey, value: string) => void;
}) {
  const t = useT();
  return (
    <Group id="settings-limits" title={t("setup.policy.limits")} description={t("setup.policy.limitsDescription")}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <LimitField
          id="max-advance-days"
          label={t("setup.policy.advanceDays")}
          name="maxAdvanceDays"
          help={t("setup.policy.advanceHelp", { max: MAX_ADVANCE_DAYS_MAX })}
          form={form}
          errors={errors}
          disabled={disabled}
          onChange={(value) => onChange("maxAdvanceDays", value)}
        />
        <LimitField
          id="max-active-per-guest"
          label={t("setup.policy.perGuest")}
          name="maxActivePerGuestPerDay"
          help={t("setup.policy.perGuestHelp", { max: MAX_ACTIVE_PER_GUEST_MAX })}
          form={form}
          errors={errors}
          disabled={disabled}
          onChange={(value) => onChange("maxActivePerGuestPerDay", value)}
        />
      </div>
    </Group>
  );
}

function useSavePolicy(venueId: string) {
  const t = useT();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (policy: Extract<ReturnType<typeof parseForm>, { ok: true }>["policy"]) =>
      api.setConfig(venueId, policy),
    // TODO(setup): A blocked date or a shorter booking horizon is saved but "availability" is not read again, so the
    // free times screen keeps offering those days for up to 30 seconds. Invalidate availability and table-availability.
    onSuccess: (saved) => {
      queryClient.setQueryData(["config", venueId], saved);
      toast.success(t("setup.policy.saved"));
    },
    onError: (err) => {
      toast.error(
        isApiError(err, "forbidden")
          ? t("setup.policy.forbidden")
          : errorMessage(err, t("setup.policy.saveFailed")),
      );
    },
  });
}

function PolicyFields({ venueId, role, config }: { venueId: string; role?: Role; config: VenueConfig }) {
  const t = useT();
  const [form, setForm] = useState<BookingPolicyForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const canEdit = role === undefined || role === "admin";

  // Reset only when the saved policy itself changes, so saving the booking rules beside this card keeps what is typed here.
  const savedPolicy = {
    maxAdvanceDays: config.maxAdvanceDays ?? null,
    maxActivePerGuestPerDay: config.maxActivePerGuestPerDay ?? null,
    blockedDates: config.blockedDates ?? [],
  };
  useSavedValue(savedPolicy, (saved) => {
    setForm(toForm(saved));
    setErrors({});
  });
  useUnsavedGuard(JSON.stringify(form) !== JSON.stringify(toForm(savedPolicy)));

  const save = useSavePolicy(venueId);

  function submit() {
    const result = parseForm(form);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    save.mutate(result.policy);
  }

  return (
    <>
      {/* Closed dates come first: they are what a restaurant changes through the year. */}
      <ClosedDates
        value={form.blockedDates}
        onChange={(blockedDates) => setForm({ ...form, blockedDates })}
        disabled={!canEdit}
        error={errors.blockedDates}
      />

      <PolicyLimits form={form} errors={errors} disabled={!canEdit} onChange={(field, value) => setForm({ ...form, [field]: value })} />

      {canEdit ? (
        <SaveBar hint={t("setup.policy.saveHint")}>
          <Button onClick={submit} pending={save.isPending} pendingLabel={t("common.saving")}>
            {t("setup.policy.save")}
          </Button>
        </SaveBar>
      ) : (
        <p className="text-sm text-muted-foreground">{t("setup.policy.adminOnly")}</p>
      )}
    </>
  );
}

export function BookingPolicyCard({ venueId, role }: { venueId: string; role?: Role }) {
  const t = useT();
  return (
    <Card id="settings-policy" className={ANCHOR}>
      {/* Each group below has its own title; a card title on top of them was a third heading in a row. */}
      <h3 className="sr-only">{t("setup.policy.title")}</h3>
      <CardContent className="space-y-6">
        <ConfigGate venueId={venueId} what={t("setup.policy.loadWhat")}>
          {(config) => <PolicyFields venueId={venueId} role={role} config={config} />}
        </ConfigGate>
      </CardContent>
    </Card>
  );
}
