import { errorMessage, isApiError } from "@/lib/error-message";
import { useT } from "@/i18n";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { ANCHOR, Group, SaveBar, useSavedValue } from "./form-parts";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { api, type Role, type VenueConfig } from "@/lib/api";

export const OVERBOOKING_MAX = 1000;

function parseCeiling(value: string): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  const n = Number(value);
  return n <= OVERBOOKING_MAX ? n : null;
}

/** The part of the venue's settings this card edits. The rest (email, outside bookings, closed dates) has its own card. */
function rulesOf(config: VenueConfig) {
  return {
    slotIntervalMinutes: config.slotIntervalMinutes,
    leadTimeMinutes: config.leadTimeMinutes,
    lastSeatingOffsetMinutes: config.lastSeatingOffsetMinutes,
    overbookingCeiling: config.overbookingCeiling ?? 0,
    seatingMinutes: config.turnTimes?.[0]?.minutes ?? 120,
  };
}

/** Booking rules and overbooking: how long a table is held, how far apart booking times are, and the limits around them. */
export function VenueSettings({ venueId, role }: { venueId: string; role?: Role }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error, isRefetching, refetch } = useVenueConfig(venueId);
  const [slotIntervalMinutes, setSlotIntervalMinutes] = useState("15");
  const [leadTimeMinutes, setLeadTimeMinutes] = useState("0");
  const [lastSeatingOffsetMinutes, setLastSeatingOffsetMinutes] = useState("0");
  const [overbookingCeiling, setOverbookingCeiling] = useState("0");
  const [seatingMinutes, setSeatingMinutes] = useState("120");
  // Only an admin can save these, so anyone else reads them and is told so, instead of meeting an error on Save.
  const canEdit = role === undefined || role === "admin";

  useSavedValue(data && rulesOf(data), (saved) => {
    setSlotIntervalMinutes(String(saved.slotIntervalMinutes));
    setLeadTimeMinutes(String(saved.leadTimeMinutes));
    setLastSeatingOffsetMinutes(String(saved.lastSeatingOffsetMinutes));
    setOverbookingCeiling(String(saved.overbookingCeiling));
    setSeatingMinutes(String(saved.seatingMinutes));
  });

  const save = useMutation({
    mutationFn: async () => {
      const ceiling = parseCeiling(overbookingCeiling);
      if (ceiling === null) throw new Error("overbooking_ceiling_invalid");
      const minutes = Number(seatingMinutes);
      if (!/^\d+$/.test(seatingMinutes.trim()) || !Number.isInteger(minutes) || minutes < 15 || minutes > 480) {
        throw new Error("seating_duration_invalid");
      }
      // Only the fields of this card are sent: the server keeps the rest of the venue's settings as they are.
      return api.setConfig(venueId, {
        slotIntervalMinutes: Number(slotIntervalMinutes) || 0,
        leadTimeMinutes: Number(leadTimeMinutes) || 0,
        lastSeatingOffsetMinutes: Number(lastSeatingOffsetMinutes) || 0,
        overbookingCeiling: ceiling,
        // A single rule applies consistently to all party sizes. Existing bookings retain their stored end times.
        turnTimes: [{ upTo: 1000, minutes }],
      });
    },
    onSuccess: (config) => {
      queryClient.setQueryData(["config", venueId], config);
      toast.success(t("setup.venue.saved"));
    },
    onError: (err) => {
      const message =
        err instanceof Error && err.message === "overbooking_ceiling_invalid"
          ? t("setup.venue.ceilingInvalid", { max: OVERBOOKING_MAX })
          : err instanceof Error && err.message === "seating_duration_invalid"
            ? t("setup.venue.durationInvalid")
            : isApiError(err, "forbidden")
            ? t("setup.venue.forbidden")
            : errorMessage(err, t("setup.venue.saveFailed"));
      toast.error(message);
    },
  });

  return (
    <Card id="settings-venue-rules" className={ANCHOR}>
      {/* Each group below has its own title; a card title on top of them was a third heading in a row. */}
      <h3 className="sr-only">{t("setup.venue.title")}</h3>
      <CardContent className="space-y-6">
        {isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : isError && !data ? (
          <LoadError compact what={t("setup.venue.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />
        ) : (
          <>
            <Group id="settings-rules" title={t("setup.venue.rules")} description={t("setup.venue.rulesDescription")}>
              <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                <MinutesField
                  id="seating-duration"
                  disabled={!canEdit}
                  label={t("setup.venue.seatingDuration")}
                  help={t("setup.venue.seatingDurationHelp")}
                  min={15}
                  max={480}
                  step={15}
                  value={seatingMinutes}
                  onChange={setSeatingMinutes}
                />
                <MinutesField
                  id="slot-interval"
                  disabled={!canEdit}
                  label={t("setup.venue.slotInterval")}
                  help={t("setup.venue.slotIntervalHelp")}
                  min={5}
                  value={slotIntervalMinutes}
                  onChange={setSlotIntervalMinutes}
                />
                <MinutesField
                  id="lead-time"
                  disabled={!canEdit}
                  label={t("setup.venue.leadTime")}
                  help={t("setup.venue.leadTimeHelp")}
                  min={0}
                  value={leadTimeMinutes}
                  onChange={setLeadTimeMinutes}
                />
                <MinutesField
                  id="last-seating"
                  disabled={!canEdit}
                  label={t("setup.venue.lastSeating")}
                  help={t("setup.venue.lastSeatingHelp")}
                  min={0}
                  value={lastSeatingOffsetMinutes}
                  onChange={setLastSeatingOffsetMinutes}
                />
              </div>
            </Group>

            <Group id="settings-overbooking" title={t("setup.venue.overbooking")} description={t("setup.venue.overbookingDescription")}>
              <div className="space-y-2">
                <Label htmlFor="overbooking-ceiling">{t("setup.venue.ceiling")}</Label>
                <Input
                  id="overbooking-ceiling"
                  type="number"
                  min={0}
                  max={OVERBOOKING_MAX}
                  step={1}
                  className="w-40 max-w-full"
                  disabled={!canEdit}
                  value={overbookingCeiling}
                  onChange={(e) => setOverbookingCeiling(e.target.value)}
                />
                <p className="text-sm text-muted-foreground">
                  {t("setup.venue.ceilingHelp")}
                </p>
              </div>
            </Group>

            {canEdit ? (
              <SaveBar hint={t("setup.venue.saveHint")}>
                <Button onClick={() => save.mutate()} disabled={save.isPending}>
                  {save.isPending ? t("common.saving") : t("setup.venue.save")}
                </Button>
              </SaveBar>
            ) : (
              <p className="text-sm text-muted-foreground">{t("setup.policy.adminOnly")}</p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** A length of time in minutes: the unit sits inside the field, and a line under it says what the number does. */
function MinutesField({
  id,
  label,
  help,
  value,
  onChange,
  min,
  max,
  step,
  disabled,
}: {
  id: string;
  label: string;
  help: string;
  value: string;
  onChange: (value: string) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
}) {
  const t = useT();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative w-40 max-w-full">
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          className="pr-12 tabular-nums"
          aria-describedby={`${id}-help`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
          {t("setup.venue.minutesUnit")}
        </span>
      </div>
      <p id={`${id}-help`} className="text-sm text-muted-foreground">{help}</p>
    </div>
  );
}
