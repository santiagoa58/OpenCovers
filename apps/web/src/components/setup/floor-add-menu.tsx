import type { Ref } from "react";
import { ChevronDownIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FloorItemShape } from "@/components/floor/floor-item-shape";
import { useT } from "@/i18n";
import { FLOOR_ITEM_TYPES } from "@/lib/floor-item-types";

/** A piece drawn small beside its name in the menu, keeping its proportions. */
function previewSize(config: { width: number; height: number }): { width: number; height: number } {
  const scale = Math.min(36 / config.width, 24 / config.height);
  return { width: Math.max(4, Math.round(config.width * scale)), height: Math.max(4, Math.round(config.height * scale)) };
}

/** The menu that adds a piece (a bar, a plant, a door) to the plan. */
export function FloorAddMenu({ buttonRef, disabled, onAdd }: { buttonRef: Ref<HTMLButtonElement>; disabled: boolean; onAdd: (type: string) => void }) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button ref={buttonRef} variant="outline" className="w-full sm:w-auto" disabled={disabled}>
          <PlusIcon aria-hidden="true" />
          {t("setup.floor.addElement")}
          <ChevronDownIcon aria-hidden="true" className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        {Object.entries(FLOOR_ITEM_TYPES).map(([type, config]) => (
          <DropdownMenuItem key={type} className="gap-3 max-sm:min-h-11" onSelect={() => onAdd(type)}>
            <span aria-hidden="true" className="flex h-6 w-9 shrink-0 items-center justify-center">
              <span className="block" style={previewSize(config)}>
                <FloorItemShape type={type} />
              </span>
            </span>
            {config.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
