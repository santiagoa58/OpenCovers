import { useEffect, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { MinusIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTables } from "@/hooks/use-tables";
import { t as say, useT } from "@/i18n";
import { api, type WaitlistEntry } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";

/** The party sizes one tap away. A larger party uses the stepper. */
const QUICK_SIZES = [1, 2, 3, 4, 5, 6, 7, 8];
const MAX_PARTY = 99;

/** A choice drawn as a chip over its (hidden) radio: filled when chosen, ringed when the keyboard is on it. */
const CHIP =
  "flex cursor-pointer items-center justify-center border bg-card font-medium transition-colors select-none hover:bg-accent " +
  "peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground " +
  "peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50";

/** Take a party that was just added off the list again. It runs from a toast, which outlives the dialog. */
async function undoAdd(queryClient: QueryClient, venueId: string, entry: WaitlistEntry) {
  try {
    const answer = await api.cancelWaitlist(venueId, entry.id);
    queryClient.setQueryData(["waitlist", venueId], answer);
    toast.success(entry.guestName ? say("waitlist.add.undoneNamed", { name: entry.guestName }) : say("waitlist.add.undone"));
  } catch (err) {
    toast.error(errorMessage(err, say("waitlist.add.undoFailed")));
  } finally {
    void queryClient.invalidateQueries({ queryKey: ["waitlist", venueId] });
  }
}

export function AddWaitlistDialog({
  venueId,
  open,
  onOpenChange,
}: {
  venueId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const tables = useTables(open ? venueId : null).data?.tables ?? [];
  const zones = [...new Set(tables.map((table) => table.zone).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const [partySize, setPartySize] = useState(2);
  const [zone, setZone] = useState("");
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPartySize(2);
    setZone("");
    setName("");
    setContact("");
  }, [open]);

  const setParty = (value: number) => setPartySize(Math.min(MAX_PARTY, Math.max(1, Math.round(value) || 1)));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    const known = new Set((queryClient.getQueryData<{ entries: WaitlistEntry[] }>(["waitlist", venueId])?.entries ?? []).map((e) => e.id));
    try {
      const answer = await api.addWaitlist(venueId, {
        partySize,
        zone: zone || undefined,
        guest: { name: name.trim() || undefined, contact: contact.trim() || undefined },
      });
      queryClient.setQueryData(["waitlist", venueId], answer);
      void queryClient.invalidateQueries({ queryKey: ["waitlist", venueId] });
      // The answer is the whole queue. The new party is the newest entry this screen had not seen.
      const newestFirst = [...answer.entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const added = newestFirst.find((entry) => !known.has(entry.id)) ?? newestFirst[0];
      const place = [...answer.entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).findIndex((entry) => entry.id === added?.id) + 1;
      const who = name.trim();
      toast.success(
        who ? t("waitlist.add.addedNamed", { name: who, position: place || answer.entries.length }) : t("waitlist.add.addedAt", { position: place || answer.entries.length }),
        added ? { action: { label: t("common.undo"), onClick: () => void undoAdd(queryClient, venueId, added) } } : undefined,
      );
      onOpenChange(false);
    } catch (err) {
      toast.error(errorMessage(err, t("waitlist.add.failed")));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("waitlist.add.title")}</DialogTitle>
          <DialogDescription>{t("waitlist.add.description")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-5">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t("waitlist.add.partySize")}</legend>
            {/* Native radios under the chips: arrow keys move between sizes and a screen reader counts them. */}
            <div className="grid grid-cols-8 gap-1.5">
              {QUICK_SIZES.map((size) => (
                <label key={size} className="relative">
                  <input
                    type="radio"
                    name="wl-party"
                    className="peer sr-only"
                    aria-label={t("common.guests", { count: size })}
                    checked={partySize === size}
                    onChange={() => setParty(size)}
                  />
                  <span aria-hidden="true" className={cn(CHIP, "h-11 rounded-lg text-base tabular-nums")}>
                    {size}
                  </span>
                </label>
              ))}
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2">
              <span className="text-sm font-medium" aria-live="polite">
                {t("common.guests", { count: partySize })}
              </span>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="icon-sm" aria-label={t("waitlist.add.fewer")} disabled={partySize <= 1} onClick={() => setParty(partySize - 1)}>
                  <MinusIcon aria-hidden="true" />
                </Button>
                <Button type="button" variant="outline" size="icon-sm" aria-label={t("waitlist.add.more")} disabled={partySize >= MAX_PARTY} onClick={() => setParty(partySize + 1)}>
                  <PlusIcon aria-hidden="true" />
                </Button>
              </div>
            </div>
          </fieldset>

          {zones.length > 1 && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t("waitlist.add.zone")}</legend>
              <div className="flex flex-wrap gap-1.5">
                {["", ...zones].map((value) => (
                  <label key={value || "any"} className="relative">
                    <input type="radio" name="wl-zone" className="peer sr-only" checked={zone === value} onChange={() => setZone(value)} />
                    <span className={cn(CHIP, "h-10 rounded-full px-3.5 text-sm")}>{value || t("waitlist.add.anyZone")}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="wl-name">{t("waitlist.add.name")}</Label>
              <Input id="wl-name" autoComplete="off" placeholder={t("waitlist.add.namePlaceholder")} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="wl-contact">{t("waitlist.add.contact")}</Label>
              <Input
                id="wl-contact"
                autoComplete="off"
                inputMode="email"
                aria-describedby="wl-contact-hint"
                placeholder={t("waitlist.add.contactPlaceholder")}
                value={contact}
                onChange={(e) => setContact(e.target.value)}
              />
            </div>
            <p id="wl-contact-hint" className="-mt-2 text-xs text-muted-foreground sm:col-span-2">
              {t("waitlist.add.contactHint")}
            </p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? t("waitlist.add.adding") : t("waitlist.add.submit", { count: partySize })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
