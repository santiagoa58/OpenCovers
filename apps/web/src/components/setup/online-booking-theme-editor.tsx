import { useState } from "react";
import { CheckIcon, PipetteIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useT, type MessageKey } from "@/i18n";
import { ACCENTS, CORNERS, FONT_ORDER, accentOf, darkPaletteOf, fitAccent, nearestCorner, themePatchFor, type AccentId, type CornerId } from "@/lib/booking-look";
import { setSectionParam } from "@/lib/settings-section";
import { ANCHOR } from "./form-parts";
import { FONT_STACKS, type Font, type FormErrors, type ThemeForm } from "@/lib/online-booking";
import { ThemePreview } from "./online-booking-theme-preview";

const ACCENT_NAMES: Record<AccentId, MessageKey> = {
  aubergine: "onlinebooking.accent.aubergine",
  wine: "onlinebooking.accent.wine",
  terracotta: "onlinebooking.accent.terracotta",
  ochre: "onlinebooking.accent.ochre",
  olive: "onlinebooking.accent.olive",
  forest: "onlinebooking.accent.forest",
  teal: "onlinebooking.accent.teal",
  navy: "onlinebooking.accent.navy",
  indigo: "onlinebooking.accent.indigo",
  graphite: "onlinebooking.accent.graphite",
};

const CORNER_NAMES: Record<CornerId, MessageKey> = {
  square: "onlinebooking.corners.square",
  soft: "onlinebooking.corners.soft",
  round: "onlinebooking.corners.round",
};

const FONT_NAMES: Record<Font, MessageKey> = {
  system: "onlinebooking.font.system",
  serif: "onlinebooking.font.serif",
  rounded: "onlinebooking.font.rounded",
};

const THEME_ERRORS = ["themeColors", "themeDarkColors", "themeRadius", "themeDarkRadius", "themeLogoUrl"] as const;

/** One of a few choices, drawn as a tile: a small sample of the choice above its name. */
function Choice({ pressed, onClick, sample, children }: { pressed: boolean; onClick: () => void; sample: React.ReactNode; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-xl border bg-card px-2 py-2.5 text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        pressed ? "border-tint bg-accent text-accent-foreground ring-1 ring-tint" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {sample}
      {children}
    </button>
  );
}

/**
 * The color of the page guests book on: one color, a corner style and a lettering. It is named for the guest page
 * everywhere, because the staff app has colors of its own (Settings, Appearance) and the two were taken for each other. Everything else (text, panels, borders,
 * the dark mode) is matched to the color in `lib/booking-look`, so there is no combination that reads badly. It has
 * no API access or saved state of its own.
 */
export function OnlineBookingThemeEditor({
  theme,
  errors,
  lowContrast,
  lowContrastDark,
  onThemeChange,
}: {
  theme: ThemeForm;
  errors: FormErrors;
  lowContrast: number | null;
  lowContrastDark: number | null;
  onThemeChange: (patch: Partial<ThemeForm>) => void;
}) {
  const t = useT();
  const accent = accentOf(theme);
  const preset = ACCENTS.find((a) => a.hex === accent);
  const custom = accent !== null && !preset;
  const dark = darkPaletteOf(theme);
  // The color as it came out of the picker, kept to say when it had to be made darker.
  const [picked, setPicked] = useState<string | null>(null);
  const adjusted = custom && picked !== null && fitAccent(picked) === accent && picked.toLowerCase() !== accent;
  const corner = CORNERS.find((c) => String(c.radius) === theme.radius.trim());
  // A look saved before this editor may hold colors set one by one, or its own corners and font for dark mode.
  const byHand = accent === null || !corner || theme.darkRadius !== "" || theme.darkFont !== "";
  const logoHost = (() => {
    try {
      return theme.logoUrl ? new URL(theme.logoUrl).host : "";
    } catch {
      return theme.logoUrl;
    }
  })();
  const problems = THEME_ERRORS.map((key) => errors[key]).filter(Boolean);

  // A color makes the whole look a matched one, so corners saved as some other number of pixels move to the nearest style.
  const pick = (hex: string) => onThemeChange({ ...themePatchFor(hex), radius: String((corner ?? nearestCorner(Number(theme.radius))).radius) });

  return (
    <fieldset id="settings-online-color" aria-labelledby="ob-look-title" className={cn("min-w-0 space-y-4", ANCHOR)}>
      <div className="space-y-1">
        <h3 id="ob-look-title" className="font-display text-lg">{t("onlinebooking.look.legend")}</h3>
        <p className="text-sm text-muted-foreground">{t("onlinebooking.look.help")}</p>
        <p className="text-sm text-muted-foreground">
          {t("onlinebooking.look.notApp")}{" "}
          <button
            type="button"
            onClick={() => setSectionParam("appearance", "push")}
            className="rounded-sm text-left font-medium text-tint underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {t("onlinebooking.look.goToAppearance")}
          </button>
        </p>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,19rem)] md:gap-8">
        <div className="min-w-0 space-y-5">
          <div className="space-y-2">
            <p id="ob-accent-label" className="text-sm font-medium">{t("onlinebooking.look.color")}</p>
            {/* biome-ignore lint/a11y/useSemanticElements: a labelled group of buttons laid out as a row or grid; a fieldset does not lay out that way in every browser */}
            <div role="group" aria-labelledby="ob-accent-label" className="flex flex-wrap gap-2.5">
              {ACCENTS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={accent === option.hex}
                  aria-label={t(ACCENT_NAMES[option.id])}
                  title={t(ACCENT_NAMES[option.id])}
                  onClick={() => {
                    setPicked(null);
                    pick(option.hex);
                  }}
                  className={cn(
                    "grid size-11 place-items-center rounded-full border border-foreground/15 text-white transition-transform outline-none hover:scale-105 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95 sm:size-10",
                    accent === option.hex && "ring-2 ring-foreground ring-offset-2 ring-offset-card",
                  )}
                  style={{ background: option.hex }}
                >
                  {accent === option.hex && <CheckIcon aria-hidden="true" className="size-5" />}
                </button>
              ))}
              {/* Any other color: the browser's own picker, behind a swatch. */}
              <label
                title={t("onlinebooking.accent.custom")}
                className={cn(
                  "relative grid size-11 cursor-pointer place-items-center rounded-full border border-dashed border-muted-foreground/60 text-muted-foreground transition-transform hover:scale-105 has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50 sm:size-10",
                  custom && "border-solid border-transparent text-white ring-2 ring-foreground ring-offset-2 ring-offset-card",
                )}
                style={custom ? { background: accent ?? undefined } : undefined}
              >
                {custom ? <CheckIcon aria-hidden="true" className="size-5" /> : <PipetteIcon aria-hidden="true" className="size-4.5" />}
                <input
                  type="color"
                  aria-label={t("onlinebooking.accent.custom")}
                  value={custom && accent ? accent : (picked ?? theme.colors.primary)}
                  onChange={(e) => {
                    setPicked(e.target.value);
                    pick(e.target.value);
                  }}
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                />
              </label>
            </div>
            <p data-testid="look-color-name" className="text-sm text-muted-foreground">
              {preset && t(ACCENT_NAMES[preset.id])}
              {custom && t("onlinebooking.accent.customValue", { hex: accent ?? "" })}
              {accent === null && t("onlinebooking.look.byHandColor")}
              {adjusted && <span className="block">{t("onlinebooking.accent.adjusted")}</span>}
            </p>
            {/* A dark page shows a lighter shade of the color (black becomes light grey), which looked like a
                mistake when nothing said so. Both shades are shown side by side with the reason. */}
            {accent !== null && (
              <p data-testid="look-dark-note" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                <span aria-hidden="true" className="inline-flex shrink-0 overflow-hidden rounded-full border border-foreground/20">
                  <span className="size-4" style={{ background: accent }} />
                  <span className="size-4" style={{ background: dark.primary }} />
                </span>
                <span className="min-w-0 flex-1 basis-48">{t("onlinebooking.look.darkNote")}</span>
              </p>
            )}
          </div>

          <div className="space-y-2">
            <p id="ob-corners-label" className="text-sm font-medium">{t("onlinebooking.corners")}</p>
            {/* biome-ignore lint/a11y/useSemanticElements: a labelled group of buttons laid out as a row or grid; a fieldset does not lay out that way in every browser */}
            <div role="group" aria-labelledby="ob-corners-label" className="grid grid-cols-3 gap-2">
              {CORNERS.map((option) => (
                <Choice
                  key={option.id}
                  pressed={corner?.id === option.id}
                  onClick={() => onThemeChange({ radius: String(option.radius), darkRadius: "" })}
                  sample={<span aria-hidden="true" className="h-5 w-9 border-2 border-current" style={{ borderRadius: Math.min(option.radius, 10) }} />}
                >
                  {t(CORNER_NAMES[option.id])}
                </Choice>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p id="ob-font-label" className="text-sm font-medium">{t("onlinebooking.font")}</p>
            {/* biome-ignore lint/a11y/useSemanticElements: a labelled group of buttons laid out as a row or grid; a fieldset does not lay out that way in every browser */}
            <div role="group" aria-labelledby="ob-font-label" className="grid grid-cols-3 gap-2">
              {FONT_ORDER.map((font) => (
                <Choice
                  key={font}
                  pressed={theme.font === font}
                  onClick={() => onThemeChange({ font, darkFont: "" })}
                  sample={<span aria-hidden="true" className="text-xl leading-none font-semibold" style={{ fontFamily: FONT_STACKS[font] }}>Aa</span> /* i18n-ok */}
                >
                  {t(FONT_NAMES[font])}
                </Choice>
              ))}
            </div>
          </div>

          {byHand && (
            <p data-testid="look-by-hand" className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
              {t("onlinebooking.look.byHand")}
            </p>
          )}

          {theme.logoUrl && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
              <p className="min-w-0 break-words text-muted-foreground">{t("onlinebooking.logo.saved", { host: logoHost })}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => onThemeChange({ logoUrl: "" })}>
                {t("onlinebooking.logo.remove")}
              </Button>
            </div>
          )}

          {problems.map((problem) => (
            <p key={problem} role="alert" className="text-sm text-destructive">{problem}</p>
          ))}
        </div>

        <div className="max-md:order-first md:sticky md:top-36 md:self-start">
          <ThemePreview theme={theme} />
        </div>
      </div>

      {lowContrast !== null && (
        <div role="alert" className="rounded-md border border-warning/50 bg-warning-soft p-3 text-sm">
          {t("onlinebooking.contrast.light", { ratio: lowContrast })}
        </div>
      )}
      {lowContrastDark !== null && (
        <div role="alert" className="rounded-md border border-warning/50 bg-warning-soft p-3 text-sm">
          {t("onlinebooking.contrast.dark", { ratio: lowContrastDark })}
        </div>
      )}
    </fieldset>
  );
}
