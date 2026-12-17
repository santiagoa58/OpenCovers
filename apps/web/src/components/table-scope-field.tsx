import { useId } from "react";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useT } from "@/i18n";
import { shortDate } from "@/lib/layout-words";

export type TableScope = "date" | "keep";

/**
 * "Only on that day" or "Keep": how long a change of the tables lasts. The line under it says what each does to the
 * other days, since that is what the person cannot see from here.
 */
export function TableScopeField({
  date,
  value,
  onChange,
  keepLabel,
  keepHint,
}: {
  date: string;
  value: TableScope;
  onChange: (value: TableScope) => void;
  keepLabel: string;
  keepHint: string;
}) {
  const t = useT();
  const labelId = useId();
  return (
    <div className="space-y-2">
      <p id={labelId} className="text-sm font-medium leading-none">
        {t("seating.tables.scope")}
      </p>
      <SegmentedControl
        fill
        labelledBy={labelId}
        value={value}
        onChange={onChange}
        options={[
          { value: "date", label: t("seating.tables.onlyOn", { date: shortDate(date) }) },
          { value: "keep", label: keepLabel },
        ]}
        className="[&>button]:px-2"
      />
      <p className="text-sm text-muted-foreground">{value === "date" ? t("seating.tables.onlyHint") : keepHint}</p>
    </div>
  );
}
