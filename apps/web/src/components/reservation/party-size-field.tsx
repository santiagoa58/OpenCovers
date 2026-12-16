import { useState } from "react";
import { MinusIcon, PlusIcon } from "lucide-react";
import { ToggleGroup } from "radix-ui";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n";

const QUICK = [1, 2, 3, 4, 5, 6, 7, 8];
/** The value of the choice that opens the stepper for a larger party. */
const MORE = "more";

const CHIP =
  "flex h-11 items-center justify-center rounded-lg border text-base font-medium tabular-nums transition-colors outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 sm:h-9 sm:text-sm";
const ON = "border-primary bg-primary text-primary-foreground shadow-xs";
const OFF = "bg-card hover:bg-accent hover:text-accent-foreground";

/**
 * How many guests. Most parties are eight or fewer, so those are one tap; a larger party opens a stepper with a
 * number field. `value` is NaN while the number field is empty.
 */
export function PartySizeField({
  id,
  value,
  onChange,
  label,
  disabled = false,
  invalid = false,
  describedBy,
  compact = false,
}: {
  /** The id of the number field of a larger party, for a `<Label htmlFor>` or a test. */
  id?: string;
  value: number;
  onChange: (value: number) => void;
  label: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  /** One row at every width, for a toolbar. */
  compact?: boolean;
}) {
  const t = useT();
  const [opened, setOpened] = useState(false);
  const large = opened || !(value <= QUICK.length);

  // A press on the size already chosen unpresses nothing: the group always has one choice.
  const choose = (next: string) => {
    if (next === "") return;
    if (next === MORE) {
      setOpened(true);
      if (!(value > QUICK.length)) onChange(QUICK.length + 1);
      return;
    }
    setOpened(false);
    onChange(Number(next));
  };

  return (
    <div className="space-y-2">
      {/* One tap target per size, each its own stop for Tab: the arrow keys are left to the page. */}
      <ToggleGroup.Root
        type="single"
        rovingFocus={false}
        value={large ? MORE : String(value)}
        onValueChange={choose}
        disabled={disabled}
        aria-label={label}
        aria-describedby={describedBy}
        className={cn("grid gap-1.5", compact ? "grid-cols-9" : "grid-cols-5 sm:grid-cols-9")}
      >
        {QUICK.map((n) => (
          <ToggleGroup.Item key={n} value={String(n)} aria-label={t("common.guests", { count: n })} className={cn(CHIP, !large && value === n ? ON : OFF)}>
            {n}
          </ToggleGroup.Item>
        ))}
        <ToggleGroup.Item
          value={MORE}
          aria-label={t("reservation.party.larger")}
          className={cn(CHIP, compact ? "" : "max-sm:col-span-2", large ? ON : OFF)}
        >
          {QUICK.length + 1}+
        </ToggleGroup.Item>
      </ToggleGroup.Root>
      {large && <Stepper id={id} label={label} value={value} onChange={onChange} disabled={disabled} invalid={invalid} />}
    </div>
  );
}

/** The number field of a larger party, with a button for one guest fewer and one more. */
function Stepper({
  id,
  label,
  value,
  onChange,
  disabled,
  invalid,
}: {
  id?: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  disabled: boolean;
  invalid: boolean;
}) {
  const t = useT();
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="shrink-0"
        aria-label={t("reservation.partyFewer")}
        disabled={disabled || !(value > 1)}
        onClick={() => onChange(Math.max(1, (Number.isFinite(value) ? value : 1) - 1))}
      >
        <MinusIcon />
      </Button>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        aria-label={label}
        aria-invalid={invalid || undefined}
        value={Number.isFinite(value) ? value : ""}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value === "" ? Number.NaN : Math.floor(Number(event.target.value)))}
        className="w-24 text-center tabular-nums"
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="shrink-0"
        aria-label={t("reservation.partyMore")}
        disabled={disabled}
        onClick={() => onChange((Number.isFinite(value) ? value : 0) + 1)}
      >
        <PlusIcon />
      </Button>
      <span className="text-sm text-muted-foreground">{t("reservation.party.guestsWord")}</span>
    </div>
  );
}
