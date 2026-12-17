import { MonitorIcon, MoonIcon, SunIcon, type LucideIcon } from "lucide-react";
import type { ThemePreference } from "@/lib/theme-context";
import type { MessageKey } from "@/i18n";

/**
 * What the top-bar menu and the Appearance tab of Settings both offer, kept in one place so the two can never show
 * a different list, name or picture.
 */
export const THEME_MODES: { id: ThemePreference; icon: LucideIcon; label: MessageKey }[] = [
  { id: "system", icon: MonitorIcon, label: "layout.theme.system" },
  { id: "light", icon: SunIcon, label: "layout.theme.light" },
  { id: "dark", icon: MoonIcon, label: "layout.theme.dark" },
];
