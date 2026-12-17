import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { LayoutChoice, Layouts, Table } from "@/lib/api";
import { changesText, layoutName, plannedText } from "@/lib/layout-words";
import { plannedChoices } from "@/lib/layouts";

/** What is planned for later, each with its day and what it changes, and for somebody who may change it a way to take it back. */
export function PlannedLayouts({
  view,
  tables,
  readOnly,
  pending,
  onDrop,
  shown,
}: {
  view: Layouts;
  /** A choice the screen already shows as what is on, which is not listed again. */
  shown?: string | null;
  /** The tables by which the changes are named: the normal ones and the extra ones. */
  tables: Table[];
  readOnly: boolean;
  pending: boolean;
  onDrop: (choice: LayoutChoice) => void;
}) {
  const t = useT();
  return (
    <ul className="space-y-2">
      {plannedChoices(view)
        .filter((choice) => choice.id !== shown)
        .map((choice) => {
        const name = layoutName(view, choice.layoutId, Boolean(choice.changes));
        const when = plannedText(choice);
        const changes = choice.changes ?? view.layouts.find((layout) => layout.id === choice.layoutId)?.changes;
        return (
          <li key={choice.id} className="flex items-center gap-2 rounded-lg border bg-background py-2 pr-1 pl-3 text-sm">
            <div className="min-w-0 flex-1 break-words">
              <p>
                <span className="font-medium">{name}</span> <span className="text-muted-foreground">{when}</span>
              </p>
              {changes && <p className="text-muted-foreground">{changesText(changes, tables)}</p>}
            </div>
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
