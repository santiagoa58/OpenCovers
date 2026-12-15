import { errorMessage } from "@/lib/error-message";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { Controller, useForm } from "react-hook-form";
import { ArmchairIcon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConsentSelect } from "@/components/reservation/consent-select";
import { FieldMessage, FormSection, Seats, StickyFooter } from "@/components/reservation/form-parts";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import { api, type Consent } from "@/lib/api";

interface WalkInValues {
  name: string;
  contact: string;
  consent: Consent;
}

/**
 * A party that is at the door now. The one thing the host must say is how many; the table is the one they tapped
 * on the plan or, without one, a free table the engine picks. Name and contact are there for whoever wants them.
 */
export function WalkInDialog({
  venueId,
  open,
  onOpenChange,
  tableId,
  tableName,
}: {
  venueId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tableId?: string;
  tableName?: string;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const { announceCreated } = useReservationActions(venueId);
  const [partySize, setPartySize] = useState(2);
  const [tried, setTried] = useState(false);
  const table = (useTables(tableId ? venueId : null).data?.tables ?? []).find((item) => item.id === tableId);
  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    formState: { isSubmitting },
  } = useForm<WalkInValues>({ defaultValues: { name: "", contact: "", consent: "unknown" } });
  const hasContact = Boolean(watch("contact")?.trim());

  useEffect(() => {
    if (!open) return;
    reset({ name: "", contact: "", consent: "unknown" });
    setPartySize(2);
    setTried(false);
  }, [open, reset]);

  const partyError = !Number.isFinite(partySize) ? t("reservation.partySizeRequired") : partySize < 1 ? t("reservation.atLeastOne") : null;
  const tight = Boolean(table) && !partyError && partySize > (table?.seats ?? 0);

  async function onSubmit(values: WalkInValues) {
    setTried(true);
    if (partyError) return;
    try {
      const created = await api.walkIn(venueId, {
        partySize,
        tables: tableId ? [tableId] : undefined,
        guest: {
          name: values.name || undefined,
          contact: values.contact || undefined,
          consent: values.consent,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["agenda", venueId] });
      await queryClient.invalidateQueries({ queryKey: ["availability", venueId] });
      await queryClient.invalidateQueries({ queryKey: ["floor", venueId] });
      announceCreated(created, t("reservation.walkIn.done"));
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err, t("reservation.walkIn.failed")));
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-5"
        // Nothing is focused for the person on open: the first control is a date or a size, and a ring on it reads as a choice already made.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{tableName ? t("reservation.walkIn.titleAtTable", { table: tableName }) : t("reservation.walkIn.title")}</DialogTitle>
          <DialogDescription>
            {tableName
              ? t("reservation.walkIn.descriptionAtTable", { table: tableName })
              : t("reservation.walkIn.description")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
          <FormSection title={t("reservation.partySize")}>
            <PartySizeField id="walkin-party" label={t("reservation.partySize")} value={partySize} invalid={tried && Boolean(partyError)} onChange={setPartySize} />
            {tried && partyError && <FieldMessage>{partyError}</FieldMessage>}
          </FormSection>

          <FormSection title={t("reservation.section.table")}>
            <div className="flex items-start gap-3 rounded-xl border bg-card px-3.5 py-3 text-sm">
              {tableName ? (
                <>
                  <ArmchairIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                  <p className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span className="font-semibold">{tableName}</span>
                    {table && <Seats count={table.seats} className="text-muted-foreground" />}
                  </p>
                </>
              ) : (
                <>
                  <SparklesIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
                  <p className="min-w-0">
                    <span className="font-medium">{t("reservation.auto.title")}</span>{" "}
                    <span className="text-muted-foreground">{t("reservation.walkIn.autoHint")}</span>
                  </p>
                </>
              )}
            </div>
            {tight && table && (
              <FieldMessage tone="warning">
                {t("reservation.walkIn.tight", { table: table.name, seats: t("common.seats", { count: table.seats }), guests: t("common.guests", { count: partySize }) })}
              </FieldMessage>
            )}
          </FormSection>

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
                  placeholder="jane@example.com" // i18n-ok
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

          <StickyFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting} className="sm:min-w-36">
              <ArmchairIcon />
              {isSubmitting ? t("reservation.walkIn.seating") : t("reservation.walkIn.seat")}
            </Button>
          </StickyFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
