import { MonitorIcon, MoonIcon, SunIcon, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { APP_THEME_HINTS, APP_THEME_NAMES, type AppTheme } from "@/lib/app-themes";
import type { ThemePreference } from "@/lib/theme";
import { useT, type MessageKey } from "@/i18n";

/**
 * What the top-bar menu and the Appearance tab of Settings both offer, kept in one place so the two can never show
 * a different list, name or picture.
 */
export const THEME_MODES: { id: ThemePreference; icon: LucideIcon; label: MessageKey }[] = [
  { id: "system", icon: MonitorIcon, label: "layout.theme.system" },
  { id: "light", icon: SunIcon, label: "layout.theme.light" },
  { id: "dark", icon: MoonIcon, label: "layout.theme.dark" },
];

/**
 * A theme in miniature: its navigation, its paper and its button colour. The element carries the theme's own name,
 * so it is drawn with that theme's colours (light or dark, as the page is) whatever theme the page is in. The large
 * one adds a line of text and a button, for where there is room to show more of the theme.
 */
export function ThemeSwatch({ theme, large = false, className }: { theme: AppTheme; large?: boolean; className?: string }) {
  if (large) {
    return (
      <span data-theme={theme} aria-hidden="true" className={cn("flex h-16 w-full overflow-hidden rounded-lg border border-foreground/15", className)}>
        <span className="flex w-1/4 flex-col gap-1 bg-sidebar p-1.5">
          <span className="h-1 w-full rounded-full bg-sidebar-primary" />
          <span className="h-1 w-2/3 rounded-full bg-sidebar-foreground/30" />
          <span className="h-1 w-3/4 rounded-full bg-sidebar-foreground/30" />
        </span>
        <span className="flex flex-1 flex-col justify-between bg-background p-2">
          <span className="h-1.5 w-2/3 rounded-full bg-foreground/70" />
          <span className="h-1 w-1/2 rounded-full bg-muted-foreground/50" />
          <span className="h-3 w-10 max-w-full self-end rounded-full bg-primary" />
        </span>
      </span>
    );
  }
  return (
    <span data-theme={theme} aria-hidden="true" className={cn("flex h-6 w-9 shrink-0 overflow-hidden rounded-md border border-foreground/20", className)}>
      <span className="w-2.5 bg-sidebar" />
      <span className="flex flex-1 items-center justify-center bg-background">
        <span className="size-2.5 rounded-full bg-primary" />
      </span>
    </span>
  );
}

/** A theme's name with the few words that say what it looks like. */
export function ThemeName({ theme }: { theme: AppTheme }) {
  const t = useT();
  return (
    <span className="flex min-w-0 flex-col text-left">
      <span className="font-medium">{t(APP_THEME_NAMES[theme])}</span>{" "}
      <span className="text-xs text-muted-foreground">{t(APP_THEME_HINTS[theme])}</span>
    </span>
  );
}
