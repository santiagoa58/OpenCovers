import { PencilIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";

export function RowActions({ label, onEdit, onRemove }: { label: string; onEdit: () => void; onRemove: () => void }) {
  const t = useT();
  return (
    <div className="ml-auto flex gap-1">
      <Button variant="ghost" size="icon" aria-label={t("setup.row.edit", { name: label })} onClick={onEdit}>
        <PencilIcon className="size-4" />
      </Button>
      <Button variant="ghost" size="icon" aria-label={t("setup.row.remove", { name: label })} onClick={onRemove}>
        <Trash2Icon className="size-4" />
      </Button>
    </div>
  );
}
