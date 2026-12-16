import {
  CalendarDaysIcon,
  LayoutGridIcon,
  SettingsIcon,
  UserCogIcon,
  UsersIcon,
} from "lucide-react";
import { t, type MessageKey } from "@/i18n";

export type ViewId =
  | "agenda"
  | "floor"
  | "availability"
  | "waitlist"
  | "setup"
  | "team";

export const NAV: {
  id: ViewId;
  labelKey: MessageKey;
  icon: typeof CalendarDaysIcon;
  adminOnly?: boolean;
}[] = [
  { id: "floor", labelKey: "layout.nav.floor", icon: LayoutGridIcon },
  { id: "agenda", labelKey: "layout.nav.agenda", icon: CalendarDaysIcon },
  { id: "waitlist", labelKey: "layout.nav.waitlist", icon: UsersIcon },
  { id: "setup", labelKey: "layout.nav.setup", icon: SettingsIcon },
  { id: "team", labelKey: "layout.nav.team", icon: UserCogIcon, adminOnly: true },
];

/**
 * The name of a screen, as the sidebar shows it. The free times of a day are a screen without an entry in the menu:
 * they are reached from where a booking is taken (the New reservation form, the + sheet), so they carry their own title.
 */
export const viewLabel = (id: ViewId): string => {
  if (id === "availability") return t("availability.title");
  const item = NAV.find((n) => n.id === id);
  return item ? t(item.labelKey) : "";
};

/** Whether the screen has an entry in the menu, and so a place to be marked as the current one. */
export const inMenu = (id: ViewId): boolean => NAV.some((n) => n.id === id);
