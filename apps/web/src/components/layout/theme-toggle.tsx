import { useEffect, useRef, useState } from "react";
import { CheckIcon, PaletteIcon, SettingsIcon } from "lucide-react";
import { Dialog } from "radix-ui";
import { APP_THEMES } from "@/lib/app-themes";
import { useTheme } from "@/lib/theme-context";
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
import { useNavigation } from "./navigation";
import { THEME_MODES } from "./theme-modes";
import { ThemeName, ThemeSwatch } from "./theme-swatch";

/**
 * How the app looks on this device: light or dark, and which named set of colours. The same choices, with the
 * language and the time format, are in Settings under Appearance; the last item of the menu goes there.
 */
export function ThemeToggle({ named = false }: { /** Write the choice out, where there is room. */ named?: boolean }) {
  const t = useT();
  const nav = useNavigation();
  const { theme, setTheme, colors, setColors } = useTheme();
  // On a phone this menu lives in the More sheet. Going to Settings from there has to close the sheet too, or it
  // would stay open over the screen that was asked for.
  const trigger = useRef<HTMLButtonElement>(null);
  const [inSheet, setInSheet] = useState(false);
  useEffect(() => setInSheet(Boolean(trigger.current?.closest('[role="dialog"]'))), []);

  const all = (
    <DropdownMenuItem data-testid="theme-all-settings" onSelect={() => nav?.goTo("setup", "appearance")}>
      <SettingsIcon className="size-4" aria-hidden="true" />
      {t("layout.theme.all")}
    </DropdownMenuItem>
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button ref={trigger} variant="ghost" size={named ? "sm" : "icon"} className={named ? "gap-1.5 px-2" : undefined} aria-label={t("layout.theme.toggle")} title={named ? undefined : t("layout.theme.toggle")}>
          {/* Always the same picture: the menu holds the colours too, and a screen or a sun says nothing of them. */}
          <PaletteIcon className="size-4" aria-hidden="true" />
          {named && <span className="text-sm font-medium">{t("layout.theme.toggle")}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-60">
        <DropdownMenuLabel className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("layout.theme.mode")}</DropdownMenuLabel>
        {THEME_MODES.map((option) => (
          <DropdownMenuItem key={option.id} onSelect={() => setTheme(option.id)}>
            <option.icon className="size-4" />
            {t(option.label)}
            {theme === option.id && <CheckIcon className="ml-auto size-4" aria-hidden="true" />}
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
            <ThemeName theme={id} />
            {colors === id && <CheckIcon className="ml-auto size-4 shrink-0" aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
        {/* Outside the dashboard there is no Settings screen to go to. */}
        {nav && (
          <>
            <DropdownMenuSeparator />
            {inSheet ? <Dialog.Close asChild>{all}</Dialog.Close> : all}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
