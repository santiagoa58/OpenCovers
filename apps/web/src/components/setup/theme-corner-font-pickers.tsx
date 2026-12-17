import { RadioGroup } from "@/components/ui/radio-group";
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
      <RadioGroup
        aria-labelledby="ob-corners-label"
        value={cornerId ?? ""}
        onValueChange={(id) => {
          const option = CORNERS.find((corner) => corner.id === id);
          if (option) onThemeChange({ radius: String(option.radius), darkRadius: "" });
        }}
        className="grid-cols-3 gap-2"
      >
        {CORNERS.map((option) => (
          <Choice
            key={option.id}
            value={option.id}
            on={cornerId === option.id}
            sample={<span aria-hidden="true" className="h-5 w-9 border-2 border-current" style={{ borderRadius: Math.min(option.radius, 10) }} />}
          >
            {t(CORNER_NAMES[option.id])}
          </Choice>
        ))}
      </RadioGroup>
    </div>
  );
}

export function ThemeFontPicker({ theme, onThemeChange }: { theme: ThemeForm; onThemeChange: (patch: Partial<ThemeForm>) => void }) {
  const t = useT();
  return (
    <div className="space-y-2">
      <p id="ob-font-label" className="text-sm font-medium">{t("onlinebooking.font")}</p>
      <RadioGroup
        aria-labelledby="ob-font-label"
        value={theme.font}
        onValueChange={(id) => {
          const font = FONT_ORDER.find((each) => each === id);
          if (font) onThemeChange({ font, darkFont: "" });
        }}
        className="grid-cols-3 gap-2"
      >
        {FONT_ORDER.map((font) => (
          <Choice
            key={font}
            value={font}
            on={theme.font === font}
            sample={<span aria-hidden="true" className="text-xl leading-none font-semibold" style={{ fontFamily: FONT_STACKS[font] }}>Aa</span> /* i18n-ok */}
          >
            {t(FONT_NAMES[font])}
          </Choice>
        ))}
      </RadioGroup>
    </div>
  );
}
