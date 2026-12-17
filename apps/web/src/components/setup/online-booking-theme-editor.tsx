import { cn } from "cn";
import { InlineAlert } from "@/components/inline-alert";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { CORNERS, accentOf, nearestCorner, themePatchFor } from "@/lib/booking-look";
import { setSectionParam } from "@/lib/settings-section";
import { hrefWith } from "@/lib/url-state";
import { AppLink } from "@/components/ui/app-link";
import { ANCHOR } from "./form-anchor";
import type { FormErrors, ThemeForm } from "@/lib/online-booking";
import { ThemePreview } from "./online-booking-theme-preview";
import { FieldMessage } from "@/components/form-parts";
import { ThemeAccentPicker } from "./theme-accent-picker";
import { ThemeCornerPicker, ThemeFontPicker } from "./theme-corner-font-pickers";

const THEME_ERRORS = ["themeColors", "themeDarkColors", "themeRadius", "themeDarkRadius", "themeLogoUrl"] as const;

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function LookIntro() {
  const t = useT();
  return (
    <div className="space-y-1">
      <h3 id="ob-look-title" className="font-display text-lg">{t("onlinebooking.look.legend")}</h3>
      <p className="text-sm text-muted-foreground">{t("onlinebooking.look.help")}</p>
      <p className="text-sm text-muted-foreground">
        {t("onlinebooking.look.notApp")}{" "}
        <AppLink
          href={hrefWith({ section: "appearance" })}
          onNavigate={() => setSectionParam("appearance", "push")}
          className="rounded-sm font-medium text-tint underline underline-offset-4 outline-none hover:text-tint/80 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {t("onlinebooking.look.goToAppearance")}
        </AppLink>
      </p>
    </div>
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
  const corner = CORNERS.find((c) => String(c.radius) === theme.radius.trim());
  // A look saved before this editor may hold colors set one by one, or its own corners and font for dark mode.
  const byHand = accent === null || !corner || theme.darkRadius !== "" || theme.darkFont !== "";
  const problems = THEME_ERRORS.map((key) => errors[key]).filter(Boolean);

  // A color makes the whole look a matched one, so corners saved as some other number of pixels move to the nearest style.
  const pick = (hex: string) => onThemeChange({ ...themePatchFor(hex), radius: String((corner ?? nearestCorner(Number(theme.radius))).radius) });

  return (
    <fieldset id="settings-online-color" aria-labelledby="ob-look-title" className={cn("min-w-0 space-y-4", ANCHOR)}>
      <LookIntro />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,19rem)] md:gap-8">
        <div className="min-w-0 space-y-5">
          <ThemeAccentPicker theme={theme} onPick={pick} />
          <ThemeCornerPicker cornerId={corner?.id} onThemeChange={onThemeChange} />
          <ThemeFontPicker theme={theme} onThemeChange={onThemeChange} />

          {byHand && (
            <p data-testid="look-by-hand" className="rounded-lg border bg-muted/50 p-3 text-sm text-muted-foreground">
              {t("onlinebooking.look.byHand")}
            </p>
          )}

          {theme.logoUrl && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
              <p className="min-w-0 break-words text-muted-foreground">{t("onlinebooking.logo.saved", { host: hostOf(theme.logoUrl) })}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => onThemeChange({ logoUrl: "" })}>
                {t("onlinebooking.logo.remove")}
              </Button>
            </div>
          )}

          {problems.map((problem) => (
            <FieldMessage key={problem}>{problem}</FieldMessage>
          ))}
        </div>

        <div className="max-md:order-first md:sticky md:top-36 md:self-start">
          <ThemePreview theme={theme} />
        </div>
      </div>

      {lowContrast !== null && (
        <InlineAlert tone="warning">{t("onlinebooking.contrast.light", { ratio: lowContrast })}</InlineAlert>
      )}
      {lowContrastDark !== null && (
        <InlineAlert tone="warning">{t("onlinebooking.contrast.dark", { ratio: lowContrastDark })}</InlineAlert>
      )}
    </fieldset>
  );
}
