import { CheckIcon, MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { APP_THEMES, APP_THEME_HINTS, APP_THEME_NAMES, type AppTheme } from "@/lib/app-themes";
import { useTheme, type ThemePreference } from "@/lib/theme";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useT } from "@/i18n";

const OPTIONS: ThemePreference[] = ["system", "light", "dark"];

/**
 * A theme in miniature: its navigation, its paper and its button colour. The element carries the theme's own name,
 * so it is drawn with that theme's colours (light or dark, as the page is) whatever theme the page is in.
 */
export function ThemeSwatch({ theme }: { theme: AppTheme }) {
  return (
    <span data-theme={theme} aria-hidden="true" className="flex h-6 w-9 shrink-0 overflow-hidden rounded-md border border-foreground/20">
      <span className="w-2.5 bg-sidebar" />
      <span className="flex flex-1 items-center justify-center bg-background">
        <span className="size-2.5 rounded-full bg-primary" />
      </span>
    </span>
  );
}

/** How the app looks on this device: light or dark, and which named set of colours. */
export function ThemeToggle({ named = false }: { /** Write the choice out, where there is room. */ named?: boolean }) {
  const t = useT();
  const { theme, resolvedTheme, setTheme, colors, setColors } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size={named ? "sm" : "icon"} className={named ? "gap-1.5 px-2" : undefined} aria-label={t("layout.theme.toggle")}>
          {theme === "system" ? <MonitorIcon className="size-4" /> : resolvedTheme === "dark" ? <MoonIcon className="size-4" /> : <SunIcon className="size-4" />}
          {named && <span className="text-sm font-medium">{t("layout.theme.toggle")}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-60">
        <DropdownMenuLabel className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("layout.theme.mode")}</DropdownMenuLabel>
        {OPTIONS.map((option) => (
          <DropdownMenuItem key={option} onSelect={() => setTheme(option)}>
            {option === "system" ? <MonitorIcon className="size-4" /> : option === "dark" ? <MoonIcon className="size-4" /> : <SunIcon className="size-4" />}
            {t(`layout.theme.${option}`)}
            {theme === option && <CheckIcon className="ml-auto size-4" aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("layout.theme.colors")}</DropdownMenuLabel>
        {APP_THEMES.map((id) => (
          // The menu stays open, so each theme can be tried on the page behind it before settling on one.
          <DropdownMenuItem
            key={id}
            data-testid={`theme-colors-${id}`}
            aria-current={colors === id ? "true" : undefined}
            onSelect={(event) => {
              event.preventDefault();
              setColors(id);
            }}
          >
            <ThemeSwatch theme={id} />
            <span className="flex min-w-0 flex-col">
              <span className="font-medium">{t(APP_THEME_NAMES[id])}</span>
              <span className="text-xs text-muted-foreground">{t(APP_THEME_HINTS[id])}</span>
            </span>
            {colors === id && <CheckIcon className="ml-auto size-4 shrink-0" aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
