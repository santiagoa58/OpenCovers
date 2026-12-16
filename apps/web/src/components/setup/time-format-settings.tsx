import { useT } from "@/i18n";
import { useUiStore } from "@/stores/ui-store";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Group } from "./form-parts";

/** How times are written on this device: two choices, both in view. Reservation times themselves do not change. */
export function TimeFormatSettings() {
  const t = useT();
  const timeFormat = useUiStore((s) => s.timeFormat);
  const setTimeFormat = useUiStore((s) => s.setTimeFormat);
  return (
    <Group id="settings-time-format" title={t("setup.display.timeFormat")} description={t("setup.display.timeHelp")}>
      <SegmentedControl
        label={t("setup.display.timeFormat")}
        value={timeFormat}
        onChange={setTimeFormat}
        fill="phone"
        options={[
          { value: "12h", label: t("setup.display.12h"), hint: t("setup.display.12hExample") },
          { value: "24h", label: t("setup.display.24h"), hint: t("setup.display.24hExample") },
        ]}
      />
    </Group>
  );
}
