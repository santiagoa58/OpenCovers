import { useT } from "@/i18n";
import { CORNERS, FONT_ORDER, type CornerId } from "@/lib/booking-look";
import { FONT_STACKS, type ThemeForm } from "@/lib/online-booking";
import { Choice } from "./theme-choice";
import { CORNER_NAMES, FONT_NAMES } from "./theme-names";

export function ThemeCornerPicker({ cornerId, onThemeChange }: { cornerId: CornerId | undefined; onThemeChange: (patch: Partial<ThemeForm>) => void }) {
  const t = useT();
  return (
    <div className="space-y-2">
      <p id="ob-corners-label" className="text-sm font-medium">{t("onlinebooking.corners")}</p>
      <fieldset aria-labelledby="ob-corners-label" className="grid grid-cols-3 gap-2">
        {CORNERS.map((option) => (
          <Choice
            key={option.id}
            pressed={cornerId === option.id}
            onClick={() => onThemeChange({ radius: String(option.radius), darkRadius: "" })}
            sample={<span aria-hidden="true" className="h-5 w-9 border-2 border-current" style={{ borderRadius: Math.min(option.radius, 10) }} />}
          >
            {t(CORNER_NAMES[option.id])}
          </Choice>
        ))}
      </fieldset>
    </div>
  );
}

export function ThemeFontPicker({ theme, onThemeChange }: { theme: ThemeForm; onThemeChange: (patch: Partial<ThemeForm>) => void }) {
  const t = useT();
  return (
    <div className="space-y-2">
      <p id="ob-font-label" className="text-sm font-medium">{t("onlinebooking.font")}</p>
      <fieldset aria-labelledby="ob-font-label" className="grid grid-cols-3 gap-2">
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
      </fieldset>
    </div>
  );
}
