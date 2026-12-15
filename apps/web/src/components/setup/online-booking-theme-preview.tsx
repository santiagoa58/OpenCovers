import { useState } from "react";
import { MoonIcon, SunIcon } from "lucide-react";
import { cn } from "cn";
import { useLocale, useT } from "@/i18n";
import { darkPaletteOf } from "@/lib/booking-look";
import { FONT_STACKS, type ThemeForm } from "@/lib/online-booking";
import { useTimeDisplay } from "@/lib/time-format";

const TIMES = ["19:30", "19:45", "20:00", "20:15", "20:30", "20:45"]; // i18n-ok
const CHOSEN = "20:00"; // i18n-ok

/** The next four days from today, as the booking page's day strip names them. Decoration only. */
function days(locale: string) {
  return Array.from({ length: 4 }, (_, i) => {
    const day = new Date();
    day.setDate(day.getDate() + i);
    return { name: day.toLocaleDateString(locale, { weekday: "short" }), number: day.getDate() };
  });
}

/**
 * A likeness of the booking page with the look being edited: the day strip, the times with one chosen, a field and
 * the two buttons, which between them use every color of the look. A switch shows it as a visitor in light or in
 * dark mode sees it. Nothing in it can be pressed: to a screen reader it is one picture.
 */
export function ThemePreview({ theme }: { theme: ThemeForm }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const [locale] = useLocale();
  const [mode, setMode] = useState<"light" | "dark">("light");
  const c = mode === "dark" ? darkPaletteOf(theme) : theme.colors;
  const radius = `${Math.min(24, Math.max(0, Number(theme.radius) || 0))}px`;
  const small = `${Math.min(12, Math.max(0, Number(theme.radius) || 0))}px`;
  const box = { background: c.surface, borderColor: c.border, borderRadius: small };
  const chosen = { background: c.primary, color: c.onPrimary, borderColor: c.primary, borderRadius: small };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{t("onlinebooking.preview.heading")}</p>
        {/* biome-ignore lint/a11y/useSemanticElements: a labelled group of buttons laid out as a row or grid; a fieldset does not lay out that way in every browser */}
        <div role="group" aria-label={t("onlinebooking.preview.mode")} className="inline-flex rounded-full border bg-muted/60 p-0.5">
          {(["light", "dark"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={mode === option}
              onClick={() => setMode(option)}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:min-h-8",
                mode === option ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option === "light" ? <SunIcon aria-hidden="true" className="size-3.5" /> : <MoonIcon aria-hidden="true" className="size-3.5" />}
              {t(option === "light" ? "onlinebooking.preview.light" : "onlinebooking.preview.dark")}
            </button>
          ))}
        </div>
      </div>

      <div
        role="img"
        aria-label={t(mode === "dark" ? "onlinebooking.preview.darkLabel" : "onlinebooking.preview.label")}
        data-testid="theme-preview"
        data-mode={mode}
        className="space-y-3.5 border p-4 text-sm shadow-sm transition-colors duration-200 sm:p-5"
        style={{ background: c.background, color: c.text, fontFamily: FONT_STACKS[theme.font], borderColor: c.border, borderRadius: radius }}
      >
        <div aria-hidden="true" className="space-y-3.5">
          <div>
            <p style={{ color: c.muted }}>{t("onlinebooking.preview.venue")}</p>
            <p className="text-lg leading-tight font-semibold">{t("onlinebooking.preview.title")}</p>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {days(locale).map((day, i) => (
              <div
                key={day.number}
                data-part={i === 0 ? "day-chosen" : "day"}
                className="border py-1.5 text-center transition-colors duration-200"
                style={i === 0 ? chosen : box}
              >
                <p className="text-[0.65rem] leading-none tracking-wide uppercase opacity-80">{day.name}</p>
                <p className="mt-1 text-base leading-none font-semibold tabular-nums">{day.number}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {TIMES.map((time) => (
              <div
                key={time}
                data-part={time === CHOSEN ? "time-chosen" : "time"}
                className="border py-2 text-center tabular-nums transition-colors duration-200"
                style={time === CHOSEN ? chosen : box}
              >
                {displayTime(time)}
              </div>
            ))}
          </div>

          {/* Left out on a phone, where the preview sits above the choices and has to leave them room. */}
          <div className="space-y-1 max-md:hidden">
            <p className="font-medium">{t("onlinebooking.preview.name")}</p>
            <div className="border px-3 py-2" style={{ background: c.background, borderColor: c.border, borderRadius: small, color: c.muted }}>
              {t("onlinebooking.preview.nameSample")}
            </div>
            <p className="text-xs" style={{ color: c.muted }}>{t("onlinebooking.preview.note")}</p>
          </div>

          <div className="flex gap-2">
            <div data-part="back" className="border px-3 py-2 text-center font-medium" style={box}>
              {t("onlinebooking.preview.back")}
            </div>
            <div data-part="book" className="flex-1 border px-3 py-2 text-center font-medium transition-colors duration-200" style={chosen}>
              {t("onlinebooking.preview.book")}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
