import { isApiError } from "@/lib/error-message";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useReservationActions } from "@/hooks/use-reservation-actions";
import { Controller, useForm } from "react-hook-form";
import { ArmchairIcon, SparklesIcon } from "lucide-react";
import { useNavigation } from "@/components/layout/navigation";
import { NoOpeningHours, useNoOpeningHours } from "@/components/no-opening-hours";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConsentSelect } from "@/components/reservation/consent-select";
import { FieldMessage, FormSection, Seats, StickyFooter } from "@/components/form-parts";
import { type Refusal, type RefusalFix, refusalOf } from "@/components/reservation/refusal";
import { PartySizeField } from "@/components/reservation/party-size-field";
import { useTables } from "@/hooks/use-tables";
import { useT } from "@/i18n";
import { api, type Consent, type TableJoin } from "@/lib/api";

interface WalkInValues {
  name: string;
  contact: string;
  consent: Consent;
}

/**
 * A party that is at the door now. The one thing the host must say is how many; the table is the one they tapped
 * on the plan or, without one, a free table the engine picks. Name and contact are there for whoever wants them.
 *
 * A party that cannot be seated is told why inside the form, above its buttons, with the way out: any free table
 * instead of the one tapped, or the waitlist when the room is full.
 */
export function WalkInDialog({
  venueId,
  open,
  onOpenChange,
  tableId: tappedId,
  tableName: tappedName,
  joined,
}: {
  venueId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tableId?: string;
  tableName?: string;
  /** The tapped table is one table with others now: the party takes them all, with the seats they have together. */
  joined?: TableJoin;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const { announceCreated } = useReservationActions(venueId);
  const [partySize, setPartySize] = useState(2);
  const [tried, setTried] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  // The table that was tapped can be given up for any free one when it turns out to be taken or too small.
  const [anyTable, setAnyTable] = useState(false);
  const nav = useNavigation();
  const noHours = useNoOpeningHours(open ? venueId : null);
  const partyRef = useRef<HTMLElement>(null);
  const tableId = anyTable ? undefined : tappedId;
  const tableIds = tableId ? (joined?.tables ?? [tableId]) : [];
  const held = (useTables(tableId ? venueId : null).data?.tables ?? []).filter((item) => tableIds.includes(item.id));
  const tableName = anyTable ? undefined : held.length > 1 ? held.map((item) => item.name).join(" + ") : tappedName;
  const seats = held.length > 0 ? (joined?.seats ?? held[0].seats) : null;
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
    setRefusal(null);
    setAnyTable(false);
  }, [open, reset]);

  const partyError = !Number.isFinite(partySize) ? t("reservation.partySizeRequired") : partySize < 1 ? t("reservation.atLeastOne") : null;
  const tight = seats !== null && !partyError && partySize > seats;

  const guests = t("common.guests", { count: partySize });

  /** The engine's refusal in the words of this form: what stopped the seating and what the host can do next. */
  function refusalFor(err: unknown): Refusal {
    const full = isApiError(err, "slot_taken") || isApiError(err, "no_suitable_table");
    if (full && tableName) {
      return { title: t("reservation.refused.walkIn.tableTaken", { table: tableName }), reason: t("reservation.refused.walkIn.tableTakenReason"), fixes: ["anyTable"] };
    }
    if (full) {
      return { title: t("reservation.refused.walkIn.noneFree"), reason: t("reservation.refused.walkIn.noneFreeReason", { guests }), fixes: nav ? ["waitlist"] : [] };
    }
    if (isApiError(err, "party_size_too_large") && tableName) {
      return {
        title: t("reservation.refused.walkIn.tableSmall", { table: tableName }),
        reason: t("reservation.refused.walkIn.tableSmallReason", { table: tableName, guests }),
        fixes: ["anyTable"],
      };
    }
    if (isApiError(err, "outside_hours")) {
      return { title: t("reservation.refused.walkIn.closed"), reason: t("reservation.refused.walkIn.closedReason"), fixes: [] };
    }
    const refused = refusalOf(err, t("reservation.refused.notSeated"));
    return isApiError(err, "table_unavailable") ? { ...refused, fixes: ["anyTable"] } : refused;
  }

  function fix(way: RefusalFix) {
    // Looking at the party size changes nothing yet, so its reason stays; the other ways out settle it.
    if (way !== "party") setRefusal(null);
    if (way === "anyTable") setAnyTable(true);
    if (way === "party") {
      // The number field when it is open, else the size that is chosen.
      const found = ["input", "[role=radio][aria-checked=true]", "[role=radio]"].map((selector) => partyRef.current?.querySelector<HTMLElement>(selector));
      found.find(Boolean)?.focus();
    }
    if (way === "waitlist") {
      onOpenChange(false);
      nav?.goTo("waitlist");
    }
  }
  const FIX_LABEL: Partial<Record<RefusalFix, string>> = {
    anyTable: t("reservation.refused.fix.anyTable"),
    party: t("reservation.refused.fix.party"),
    waitlist: t("reservation.refused.fix.waitlist"),
  };

  async function onSubmit(values: WalkInValues) {
    setTried(true);
    setRefusal(null);
    if (partyError) {
      setRefusal({ title: t("reservation.refused.party"), reason: partyError, fixes: ["party"] });
      return;
    }
    try {
      const created = await api.walkIn(venueId, {
        partySize,
        tables: tableIds.length > 0 ? tableIds : undefined,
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
      setRefusal(refusalFor(err));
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
          {/* Nothing opens without opening hours, a walk-in included: say so first, with the way to add them. */}
          {noHours && <NoOpeningHours venueId={venueId} variant="inline" />}

          <FormSection title={t("reservation.partySize")}>
            <span ref={partyRef} className="block">
              <PartySizeField
                id="walkin-party"
                label={t("reservation.partySize")}
                value={partySize}
                invalid={tried && Boolean(partyError)}
                onChange={(next) => {
                  setRefusal(null);
                  setPartySize(next);
                }}
              />
            </span>
            {tried && partyError && <FieldMessage>{partyError}</FieldMessage>}
          </FormSection>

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
            {tight && tableName && (
              <FieldMessage tone="warning">
                {t("reservation.walkIn.tight", { table: tableName, seats: t("common.seats", { count: seats }), guests: t("common.guests", { count: partySize }) })}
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

          {refusal && (
            <InlineAlert
              reveal={refusal}
              title={refusal.title}
              action={
                refusal.fixes.length > 0 &&
                refusal.fixes.map((way, index) => (
                  <Button key={way} type="button" size="sm" variant={index === 0 ? "default" : "outline"} className="min-h-11 sm:min-h-0" onClick={() => fix(way)}>
                    {FIX_LABEL[way]}
                  </Button>
                ))
              }
            >
              {refusal.reason}
            </InlineAlert>
          )}

          <StickyFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={isSubmitting || noHours} className="sm:min-w-36">
              <ArmchairIcon />
              {isSubmitting ? t("reservation.walkIn.seating") : t("reservation.walkIn.seat")}
            </Button>
          </StickyFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
