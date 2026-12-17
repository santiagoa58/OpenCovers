import { ArmchairIcon, SparklesIcon } from "lucide-react";
import { Controller, type Control, type UseFormRegister } from "react-hook-form";
import { FieldMessage, FormSection, Seats } from "@/components/form-parts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/i18n";
import { ConsentSelect } from "./consent-select";
import type { WalkInValues } from "./walk-in-model";

/** The table the party gets: the one tapped on the plan, or a free one the engine picks. */
export function WalkInTable({
  tableName,
  seats,
  tight,
  partySize,
}: {
  tableName: string | undefined;
  seats: number | null;
  tight: boolean;
  partySize: number;
}) {
  const t = useT();
  return (
    <FormSection title={t("reservation.section.table")}>
      <div className="flex items-start gap-3 rounded-xl border bg-card px-3.5 py-3 text-sm">
        {tableName ? (
          <>
            <ArmchairIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-tint" />
            <p className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="font-semibold">{tableName}</span>
              {seats !== null && <Seats count={seats} className="text-muted-foreground" />}
            </p>
          </>
        ) : (
          <>
            <SparklesIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-tint" />
            <p className="min-w-0">
              <span className="font-medium">{t("reservation.auto.title")}</span>{" "}
              <span className="text-muted-foreground">{t("reservation.walkIn.autoHint")}</span>
            </p>
          </>
        )}
      </div>
      {tight && tableName && seats !== null && (
        <FieldMessage tone="warning">
          {t("reservation.walkIn.tight", { table: tableName, seats: t("common.seats", { count: seats }), guests: t("common.guests", { count: partySize }) })}
        </FieldMessage>
      )}
    </FormSection>
  );
}

/** Name and contact, for whoever wants them. */
export function WalkInGuest({
  register,
  control,
  hasContact,
}: {
  register: UseFormRegister<WalkInValues>;
  control: Control<WalkInValues>;
  hasContact: boolean;
}) {
  const t = useT();
  return (
    <FormSection title={t("reservation.section.guest")} aside={<span className="text-xs text-muted-foreground">{t("common.optional")}</span>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="walkin-name">{t("reservation.guestName")}</Label>
          <Input id="walkin-name" autoComplete="off" placeholder={t("reservation.guestNamePlaceholder")} {...register("name")} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="walkin-contact">{t("reservation.contact")}</Label>
          <Input
            id="walkin-contact"
            autoComplete="off"
            placeholder={t("reservation.contactPlaceholder")}
            {...register("contact")}
          />
        </div>
      </div>
      {/* Consent is about the contact: without one there is nothing to consent to, and it stays "not asked". */}
      {hasContact && (
        <div className="space-y-1.5">
          <Label htmlFor="walkin-consent">{t("reservation.contactConsent")}</Label>
          <Controller
            name="consent"
            control={control}
            render={({ field }) => <ConsentSelect id="walkin-consent" value={field.value} onChange={field.onChange} />}
          />
        </div>
      )}
    </FormSection>
  );
}
