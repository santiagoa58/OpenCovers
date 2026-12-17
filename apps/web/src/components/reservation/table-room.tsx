import type { CanvasTable } from "@/components/floor/canvas-model";
import { FloorCanvas } from "@/components/floor/floor-canvas";
import type { Table, TableAvailability } from "@/lib/api";
import { idsOf, type TableChoice } from "@/lib/table-choices";

/** A table as the floor plan draws it while one is chosen: free, taken by somebody else until a time, or closed. */
function drawnTable(table: Table, choice: TableChoice | undefined, hold: TableAvailability | undefined): CanvasTable {
  const place = { id: table.id, name: table.name, seats: table.seats, zone: table.zone, shape: table.shape, posX: table.posX, posY: table.posY, rotation: table.rotation };
  if (!choice || choice.unavailable) return { ...place, occupied: false, state: "free", closed: true };
  if (hold) return { ...place, occupied: true, state: "seated", until: hold.reservedUntil };
  return { ...place, occupied: false, state: "free" };
}

/**
 * The tables to choose from on the floor plan, where they stand: free, or taken and until when. A tap chooses a table
 * exactly as its card in the list does, and the chosen ones are pointed out.
 */
export function TableRoom({ tables, choices, selected, taken, lockedOf, labelledBy, onPick }: {
  tables: Table[];
  choices: TableChoice[];
  selected: string[];
  taken: Map<string, TableAvailability>;
  lockedOf: (table: TableChoice) => boolean;
  labelledBy?: string;
  onPick: (table: TableChoice) => void;
}) {
  const choiceOf = (id: string) => choices.find((choice) => idsOf(choice).includes(id));
  return (
    <fieldset aria-labelledby={labelledBy} className="min-w-0">
      <FloorCanvas
        tables={tables.map((table) => drawnTable(table, choiceOf(table.id), taken.get(table.id)))}
        mode="view"
        highlight={selected}
        onTap={(id) => {
          const choice = choiceOf(id);
          if (choice && !lockedOf(choice)) onPick(choice);
        }}
      />
    </fieldset>
  );
}
