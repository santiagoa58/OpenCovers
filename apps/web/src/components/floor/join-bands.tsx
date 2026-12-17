import type { CanvasTable, NodeKind, Point } from "./canvas-model";
import { NODE } from "./canvas-styles";

/** Joined tables stand on one band, so they read as one table from across the room. */
export function JoinBands({
  tables,
  posOf,
  crop,
}: {
  tables: CanvasTable[];
  posOf: (kind: NodeKind, id: string, x: number, y: number) => Point;
  crop: Point;
}) {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible">
      {tables.map((t) => {
        if (!t.joined || t.joined.tables[0] !== t.id) return null;
        const points = t.joined.tables.flatMap((id) => {
          const member = tables.find((other) => other.id === id);
          if (!member) return [];
          const pos = posOf("table", id, member.posX, member.posY);
          return [`${pos.x - crop.x + NODE / 2},${pos.y - crop.y + NODE / 2}`];
        });
        return (
          <polyline key={t.id} data-testid="floor-join" points={points.join(" ")} fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={26} className="stroke-tint/45" />
        );
      })}
    </svg>
  );
}
