import { CheckIcon, SmartphoneIcon } from "lucide-react";
import { cn } from "cn";
import { Pill } from "@/components/pill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { THEME_MODES } from "@/components/layout/theme-modes";
import { ThemeName, ThemeSwatch } from "@/components/layout/theme-swatch";
import { LOCALES, LOCALE_NAMES, useLocale, useT } from "@/i18n";
import { AppLink } from "@/components/ui/app-link";
import { hrefWith } from "@/lib/url-state";
import { APP_THEMES, type AppTheme } from "@/lib/app-themes";
import { useTheme } from "@/lib/theme-context";
import { RadioGroup, RadioGroupCard } from "@/components/ui/radio-group";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { ANCHOR } from "./form-anchor";
import { Group } from "./form-parts";
import { TimeFormatSettings } from "./time-format-settings";

/** The colour themes side by side, as tiles with a sample of each; one is chosen. */
function ThemeTiles({ colors, onChange }: { colors: string; onChange: (id: AppTheme) => void }) {
  const t = useT();
  return (
    <RadioGroup
      aria-label={t("setup.appearance.theme")}
      value={colors}
      onValueChange={(id) => {
        const chosen = APP_THEMES.find((theme) => theme === id);
        if (chosen) onChange(chosen);
      }}
      className="grid-cols-2 max-2xs:grid-cols-1 sm:grid-cols-3 xl:grid-cols-5"
    >
      {APP_THEMES.map((id) => {
        const chosen = colors === id;
        return (
          <RadioGroupCard
            key={id}
            value={id}
            data-testid={`appearance-theme-${id}`}
            className={cn(
              "relative flex flex-col gap-2.5 rounded-xl border bg-card p-2.5 text-sm press-soft hover:border-foreground/30",
              chosen && "border-tint ring-1 ring-tint",
            )}
          >
            <ThemeSwatch theme={id} large />
            <span className="flex items-start justify-between gap-2 px-0.5 pb-0.5">
              <ThemeName theme={id} />
              {/* The tick is the second sign of the chosen theme, beside the outline. */}
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full transition-opacity",
                  chosen ? "bg-primary text-primary-foreground opacity-100" : "opacity-0",
                )}
              >
                <CheckIcon className="size-3.5" />
              </span>
            </span>
          </RadioGroupCard>
        );
      })}
    </RadioGroup>
  );
}

/**
 * How the app looks on this device: the colour theme, light or dark, the language and the time format. Every choice
 * takes effect at once and is kept in this browser, so there is nothing to save. The themes and the light or dark
 * choice are the ones of the top-bar menu (`theme-options`), shown here with room to compare them.
 */
export function AppearanceSettings({ onOpenBookingPageColor }: { /** Given to an admin: where the guest page's own colour is set. */ onOpenBookingPageColor?: () => void }) {
  const t = useT();
  const { theme, setTheme, colors, setColors } = useTheme();
  const [locale, setLocale] = useLocale();

  return (
    <Card id="settings-appearance-card" className={ANCHOR}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <CardTitle>{t("setup.appearance.title")}</CardTitle>
          <Pill tone="info">
            <SmartphoneIcon aria-hidden="true" className="size-3.5" />
            {t("setup.appearance.deviceOnly")}
          </Pill>
        </div>
        <CardDescription>{t("setup.appearance.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        <Group id="settings-theme" title={t("setup.appearance.theme")} description={t("setup.appearance.themeHelp")}>
          <ThemeTiles colors={colors} onChange={setColors} />
        </Group>

        <Group id="settings-mode" title={t("layout.theme.mode")} description={t("setup.appearance.modeHelp")}>
          <SegmentedControl
            label={t("layout.theme.mode")}
            value={theme}
            onChange={setTheme}
            options={THEME_MODES.map((mode) => ({ value: mode.id, icon: mode.icon, label: t(mode.label) }))}
            fill="phone"
          />
        </Group>

        <Group id="settings-language" title={t("common.language")} description={t("setup.appearance.languageHelp")}>
          <SegmentedControl
            label={t("common.language")}
            value={locale}
            onChange={setLocale}
            options={LOCALES.map((l) => ({ value: l, label: LOCALE_NAMES[l], lang: l }))}
            fill="phone"
          />
        </Group>

        <TimeFormatSettings />

        {onOpenBookingPageColor && (
          <p className="border-t pt-5 text-sm text-muted-foreground">
            {t("setup.appearance.notGuestPage")}{" "}
            <AppLink
              href={hrefWith({ section: "online" })}
              onNavigate={onOpenBookingPageColor}
              className="rounded-sm font-medium text-tint underline underline-offset-4 outline-none hover:text-tint/80 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {t("setup.appearance.goToGuestPage")}
            </AppLink>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
