import { useState } from "react";
import { CheckIcon, PipetteIcon } from "lucide-react";
import { cn } from "cn";
import { RadioGroup, RadioGroupCard } from "@/components/ui/radio-group";
import { useT } from "@/i18n";
import { ACCENTS, accentOf, darkPaletteOf, fitAccent } from "@/lib/booking-look";
import type { ThemeForm } from "@/lib/online-booking";
import { ACCENT_NAMES } from "./theme-names";

function AccentSwatches({ accent }: { accent: string | null }) {
  const t = useT();
  return (
    <>
      {ACCENTS.map((option) => (
        <RadioGroupCard
          key={option.id}
          value={option.id}
          aria-label={t(ACCENT_NAMES[option.id])}
          title={t(ACCENT_NAMES[option.id])}
          className={cn(
            "grid size-11 place-items-center rounded-full border border-foreground/15 text-white hover:scale-105 sm:size-10",
            accent === option.hex && "ring-2 ring-foreground ring-offset-2 ring-offset-card",
          )}
          style={{ background: option.hex }}
        >
          {accent === option.hex && <CheckIcon aria-hidden="true" className="size-5" />}
        </RadioGroupCard>
      ))}
    </>
  );
}

/** Any other color: the browser's own picker, behind a swatch. */
function CustomSwatch({ accent, custom, value, onPick }: { accent: string | null; custom: boolean; value: string; onPick: (hex: string) => void }) {
  const t = useT();
  return (
    <label
      title={t("onlinebooking.accent.custom")}
      className={cn(
        "relative grid size-11 cursor-pointer place-items-center rounded-full border border-dashed border-muted-foreground/60 text-muted-foreground press hover:scale-105 has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50 sm:size-10",
        custom && "border-solid border-transparent text-white ring-2 ring-foreground ring-offset-2 ring-offset-card",
      )}
      style={custom ? { background: accent ?? undefined } : undefined}
    >
      {custom ? <CheckIcon aria-hidden="true" className="size-5" /> : <PipetteIcon aria-hidden="true" className="size-4.5" />}
      <input
        type="color"
        aria-label={t("onlinebooking.accent.custom")}
        value={value}
        onChange={(e) => onPick(e.target.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </label>
  );
}

/**
 * A dark page shows a lighter shade of the color (black becomes light grey), which looked like a mistake when
 * nothing said so. Both shades are shown side by side with the reason.
 */
function DarkNote({ accent, darkPrimary }: { accent: string; darkPrimary: string }) {
  const t = useT();
  return (
    <p data-testid="look-dark-note" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
      <span aria-hidden="true" className="inline-flex shrink-0 overflow-hidden rounded-full border border-foreground/20">
        <span className="size-4" style={{ background: accent }} />
        <span className="size-4" style={{ background: darkPrimary }} />
      </span>
      <span className="min-w-0 flex-1 basis-48">{t("onlinebooking.look.darkNote")}</span>
    </p>
  );
}

/** The one color of the page: ten matched ones, or any other from the browser's picker. */
export function ThemeAccentPicker({ theme, onPick }: { theme: ThemeForm; onPick: (hex: string) => void }) {
  const t = useT();
  const accent = accentOf(theme);
  const preset = ACCENTS.find((a) => a.hex === accent);
  const custom = accent !== null && !preset;
  // The color as it came out of the picker, kept to say when it had to be made darker.
  const [picked, setPicked] = useState<string | null>(null);
  const adjusted = custom && picked !== null && fitAccent(picked) === accent && picked.toLowerCase() !== accent;
  return (
    <div className="space-y-2">
      <p id="ob-accent-label" className="text-sm font-medium">{t("onlinebooking.look.color")}</p>
      {/* The swatch of any other color sits in the row with them; it is the browser's own picker, not one of the radios. */}
      <RadioGroup
        aria-labelledby="ob-accent-label"
        value={preset?.id ?? ""}
        onValueChange={(id) => {
          const option = ACCENTS.find((each) => each.id === id);
          if (!option) return;
          setPicked(null);
          onPick(option.hex);
        }}
        className="flex flex-wrap gap-2.5"
      >
        <AccentSwatches accent={accent} />
        <CustomSwatch
          accent={accent}
          custom={custom}
          value={custom && accent ? accent : (picked ?? theme.colors.primary)}
          onPick={(hex) => {
            setPicked(hex);
            onPick(hex);
          }}
        />
      </RadioGroup>
      <p data-testid="look-color-name" className="text-sm text-muted-foreground">
        {preset && t(ACCENT_NAMES[preset.id])}
        {custom && t("onlinebooking.accent.customValue", { hex: accent ?? "" })}
        {accent === null && t("onlinebooking.look.byHandColor")}
        {adjusted && <span className="block">{t("onlinebooking.accent.adjusted")}</span>}
      </p>
      {accent !== null && <DarkNote accent={accent} darkPrimary={darkPaletteOf(theme).primary} />}
    </div>
  );
}
