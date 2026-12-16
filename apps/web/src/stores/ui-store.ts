import { create } from "zustand";
import { persist } from "zustand/middleware";
import { detectLocale, isLocale, type Locale } from "@/i18n/locales";

export type TimeFormat = "12h" | "24h";

interface UiState {
  venueId: string | null;
  setVenue: (venueId: string) => void;
  /** The restaurant that was open is not kept for the next person on this device. */
  forgetVenue: () => void;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  locale: Locale;
  setLocale: (locale: Locale) => void;
  timeFormat: TimeFormat;
  setTimeFormat: (format: TimeFormat) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      venueId: null,
      setVenue: (venueId) => set({ venueId }),
      forgetVenue: () => set({ venueId: null }),
      sidebarCollapsed: false,
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      locale: detectLocale(),
      setLocale: (locale) => set({ locale }),
      timeFormat: "24h",
      setTimeFormat: (timeFormat) => set({ timeFormat }),
    }),
    {
      name: "opencovers-ui",
      // A stored language or time format this build no longer has falls back to the default.
      merge: (stored, current) => {
        const merged = { ...current, ...(stored as Partial<UiState>) };
        return {
          ...merged,
          locale: isLocale(merged.locale) ? merged.locale : current.locale,
          timeFormat: merged.timeFormat === "12h" || merged.timeFormat === "24h" ? merged.timeFormat : current.timeFormat,
        };
      },
    },
  ),
);
