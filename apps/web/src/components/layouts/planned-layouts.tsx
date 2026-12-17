import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { LayoutChoice, Layouts } from "@/lib/api";
import { layoutName, plannedText } from "@/lib/layout-words";
import { plannedChoices } from "@/lib/layouts";

/** What is planned for later, each with its day and what it changes, and for somebody who may change it a way to take it back. */
export function PlannedLayouts({
  view,
  readOnly,
  pending,
  onDrop,
}: {
  view: Layouts;
  readOnly: boolean;
  pending: boolean;
  onDrop: (choice: LayoutChoice) => void;
}) {
  const t = useT();
  return (
    <ul>
      {plannedChoices(view).map((choice) => {
        const name = layoutName(view, choice.layoutId, Boolean(choice.changes));
        const when = plannedText(choice);
        return (
          <li key={choice.id} className="flex items-center justify-between gap-3 py-1 text-sm">
            <span className="min-w-0 break-words">
              <span className="font-medium">{name}</span> <span className="text-muted-foreground">{when}</span>
            </span>
            {!readOnly && (
              <Button variant="ghost" size="icon" disabled={pending} aria-label={t("layouts.sheet.drop", { name, date: when })} onClick={() => onDrop(choice)}>
                <XIcon aria-hidden="true" />
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
