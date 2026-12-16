import { MinusIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { STAY_MAX, STAY_MIN } from "@/lib/seating-draft";
import { stayText } from "./stay-text";

const STEP = 15;

/** How long a party keeps its table, in quarters of an hour, next to what the restaurant gives a party of this size. */
export function StayField({ value, usual, onChange }: { value: number; usual: number; onChange: (minutes: number) => void }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("seating.party.shorter")}
          disabled={value - STEP < STAY_MIN}
          onClick={() => onChange(value - STEP)}
        >
          <MinusIcon />
        </Button>
        <output aria-live="polite" className="min-w-24 text-center font-semibold tabular-nums">
          {stayText(value, t)}
        </output>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("seating.party.longer")}
          disabled={value + STEP > STAY_MAX}
          onClick={() => onChange(value + STEP)}
        >
          <PlusIcon />
        </Button>
      </div>
      {value === usual ? (
        <span className="text-sm text-muted-foreground">{t("seating.party.usual", { time: stayText(usual, t) })}</span>
      ) : (
        <Button type="button" variant="ghost" size="sm" className="min-h-11 sm:min-h-8" onClick={() => onChange(usual)}>
          {t("seating.party.useUsual", { time: stayText(usual, t) })}
        </Button>
      )}
    </div>
  );
}
