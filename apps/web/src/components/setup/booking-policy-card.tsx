import { errorMessage, isApiError } from "@/lib/error-message";
import { CalendarOffIcon, PlusIcon, XIcon } from "lucide-react";
import { currentLocale, useT } from "@/i18n";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ANCHOR, Group, SaveBar, useSavedValue } from "./form-parts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { useVenueConfig } from "@/hooks/use-venue-config";
import { api, type Role } from "@/lib/api";
import {
  MAX_ACTIVE_PER_GUEST_MAX,
  MAX_ADVANCE_DAYS_MAX,
  blockedRanges,
  formatBlockedDates,
  mergeRanges,
  parseForm,
  toForm,
  type BookingPolicyForm,
  type FormErrors,
} from "@/lib/booking-policy";

const EMPTY_FORM: BookingPolicyForm = {
  maxAdvanceDays: "",
  maxActivePerGuestPerDay: "",
  blockedDates: "",
};

export function BookingPolicyCard({ venueId, role }: { venueId: string; role?: Role }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data, isPending, isError, error: loadError, isRefetching, refetch } = useVenueConfig(venueId);
  const [form, setForm] = useState<BookingPolicyForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const canEdit = role === undefined || role === "admin";

  // Reset only when the saved policy itself changes, so saving the booking rules beside this card keeps what is typed here.
  useSavedValue(
    data && {
      maxAdvanceDays: data.maxAdvanceDays ?? null,
      maxActivePerGuestPerDay: data.maxActivePerGuestPerDay ?? null,
      blockedDates: data.blockedDates ?? [],
    },
    (saved) => {
      setForm(toForm(saved));
      setErrors({});
    },
  );

  const save = useMutation({
    mutationFn: (policy: Extract<ReturnType<typeof parseForm>, { ok: true }>["policy"]) =>
      api.setConfig(venueId, policy),
    onSuccess: (config) => {
      queryClient.setQueryData(["config", venueId], config);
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

  function submit() {
    const result = parseForm(form);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    save.mutate(result.policy);
  }

  function field(key: keyof BookingPolicyForm) {
    return {
      value: form[key],
      disabled: !canEdit,
      "aria-invalid": errors[key] ? true : undefined,
      "aria-describedby": errors[key] ? `${key}-error` : undefined,
    };
  }

  function error(key: keyof BookingPolicyForm) {
    return errors[key] ? (
      <p id={`${key}-error`} role="alert" className="text-sm text-destructive">
        {errors[key]}
      </p>
    ) : null;
  }

  return (
    <Card id="settings-policy" className={ANCHOR}>
      {/* Each group below has its own title; a card title on top of them was a third heading in a row. */}
      <h3 className="sr-only">{t("setup.policy.title")}</h3>
      <CardContent className="space-y-6">
        {isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : isError && !data ? (
          <LoadError compact what={t("setup.policy.loadWhat")} error={loadError} retrying={isRefetching} onRetry={() => void refetch()} />
        ) : (
          <>
            {/* Closed dates come first: they are what a restaurant changes through the year. */}
            <ClosedDates
              value={form.blockedDates}
              onChange={(blockedDates) => setForm({ ...form, blockedDates })}
              disabled={!canEdit}
              error={errors.blockedDates}
            />

            <Group id="settings-limits" title={t("setup.policy.limits")} description={t("setup.policy.limitsDescription")}>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="max-advance-days">{t("setup.policy.advanceDays")}</Label>
                  <Input
                    id="max-advance-days"
                    type="text"
                    inputMode="numeric"
                    placeholder={t("setup.policy.noLimit")}
                    {...field("maxAdvanceDays")}
                    onChange={(e) => setForm({ ...form, maxAdvanceDays: e.target.value })}
                  />
                  {error("maxAdvanceDays")}
                  <p className="text-sm text-muted-foreground">
                    {t("setup.policy.advanceHelp", { max: MAX_ADVANCE_DAYS_MAX })}
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="max-active-per-guest">{t("setup.policy.perGuest")}</Label>
                  <Input
                    id="max-active-per-guest"
                    type="text"
                    inputMode="numeric"
                    placeholder={t("setup.policy.noLimit")}
                    {...field("maxActivePerGuestPerDay")}
                    onChange={(e) => setForm({ ...form, maxActivePerGuestPerDay: e.target.value })}
                  />
                  {error("maxActivePerGuestPerDay")}
                  <p className="text-sm text-muted-foreground">
                    {t("setup.policy.perGuestHelp", { max: MAX_ACTIVE_PER_GUEST_MAX })}
                  </p>
                </div>
              </div>
            </Group>

            {canEdit ? (
              <SaveBar hint={t("setup.policy.saveHint")}>
                <Button onClick={submit} disabled={save.isPending}>
                  {save.isPending ? t("common.saving") : t("setup.policy.save")}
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

/** "Fri, Dec 25, 2026", in the language of the app. */
function dayLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat(currentLocale(), { weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(
    new Date(year, month - 1, day),
  );
}

/**
 * The days guests cannot book: a list to read, a remove button on each, and two date pickers to add a day or a run
 * of days. Nothing to type in a special format.
 */
function ClosedDates({
  value,
  onChange,
  disabled,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  error?: string;
}) {
  const t = useT();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const ranges = blockedRanges(value);
  const write = (next: { from: string; to: string }[]) => onChange(formatBlockedDates(mergeRanges(next)));
  const backwards = from !== "" && to !== "" && to < from;

  function add() {
    if (!from || backwards) return;
    write([...ranges, { from, to: to || from }]);
    setFrom("");
    setTo("");
  }

  return (
    <fieldset id="settings-closed" className={cn("min-w-0 space-y-3", ANCHOR)} aria-labelledby="blocked-dates-title" aria-describedby="blocked-dates-help">
      {/* Drawn as the title of a group, like the one under it. A legend only names its fieldset as the first child, so the heading does it. */}
      <div>
        <h3 id="blocked-dates-title" className="font-display text-lg">{t("setup.policy.blockedDates")}</h3>
        <p id="blocked-dates-help" className="text-sm text-muted-foreground">{t("setup.policy.blockedHelp")}</p>
      </div>

      {ranges.length === 0 ? (
        <p className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2.5 text-sm text-muted-foreground">
          <CalendarOffIcon aria-hidden="true" className="size-4" />
          {t("setup.policy.blockedNone")}
        </p>
      ) : (
        <ul data-testid="closed-dates" className="flex flex-wrap gap-2">
          {ranges.map((range) => {
            const label = range.from === range.to ? dayLabel(range.from) : t("setup.policy.blockedRange", { from: dayLabel(range.from), to: dayLabel(range.to) });
            return (
              <li key={`${range.from}:${range.to}`} className="inline-flex items-center gap-1 rounded-full border bg-muted/60 py-1 pr-1 pl-3 text-sm">
                <CalendarOffIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
                <span>{label}</span>
                {!disabled && (
                  <button
                    type="button"
                    aria-label={t("setup.policy.blockedRemove", { dates: label })}
                    onClick={() => write(ranges.filter((other) => other !== range))}
                    className="flex size-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background hover:text-destructive focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <XIcon aria-hidden="true" className="size-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!disabled && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="max-w-full min-w-0 space-y-1.5">
            <Label htmlFor="blocked-from">{t("setup.policy.blockedFrom")}</Label>
            <Input id="blocked-from" type="date" className="w-44 max-w-full" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="max-w-full min-w-0 space-y-1.5">
            <Label htmlFor="blocked-to">{t("setup.policy.blockedTo")}</Label>
            <Input
              id="blocked-to"
              type="date"
              className="w-44 max-w-full"
              min={from || undefined}
              aria-invalid={backwards || undefined}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <Button type="button" variant="outline" onClick={add} disabled={!from || backwards}>
            <PlusIcon />
            {t("setup.policy.blockedAdd")}
          </Button>
        </div>
      )}
      {backwards && <p role="alert" className="text-sm text-destructive">{t("setup.policy.blockedBackwards")}</p>}
      {error && (
        <p id="blockedDates-error" role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  );
}
