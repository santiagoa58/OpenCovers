import { useState, type ReactNode } from "react";
import { Ticker } from "@/components/ui/ticker";
import { ArmchairIcon } from "lucide-react";
import { cn } from "cn";
import { EmptyState } from "@/components/empty-state";
import { AsyncContent } from "@/components/async-content";
import { canEditSetup, useNavigation } from "@/components/layout/navigation";
import { AppLink } from "@/components/ui/app-link";
import { Button } from "@/components/ui/button";
import { viewHref } from "@/components/use-dashboard-navigation";
import { FilterChips } from "@/components/ui/filter-chips";
import { Skeleton } from "@/components/ui/skeleton";
import { useT, type MessageKey } from "@/i18n";
import type { FloorTable } from "@/lib/api";
import type { CanvasItem, CanvasTable, TableTone } from "./canvas-model";
import { roomCounts } from "./room-counts";
import { FloorCanvas } from "./floor-canvas";

interface FloorRoomProps {
  venueId: string;
  tables: FloorTable[];
  bookingTables: CanvasTable[];
  items: CanvasItem[];
  availabilityError: boolean;
  loading: boolean;
  error: unknown;
  retrying: boolean;
  onRetry: () => void;
  onSeat: (tableId: string) => void;
  onMove: (reservationId: string, targetTableId: string) => void;
  onMoveRequest?: (tableId: string) => void;
  onOpen?: (tableId: string) => void;
  onQuickStatus?: (tableId: string, status: "seated" | "attended") => void;
  moving: boolean;
  highlight?: string[];
  /** Shown over the plan while a party is being moved. */
  banner?: ReactNode;
}

const LEGEND: { tone: TableTone; labelKey: MessageKey; swatch: string }[] = [
  { tone: "free", labelKey: "floor.free", swatch: "border border-state-free-edge bg-state-free" },
  { tone: "reserved", labelKey: "floor.occupied", swatch: "bg-state-reserved" },
  { tone: "late", labelKey: "floor.legend.late", swatch: "bg-state-late" },
  { tone: "seated", labelKey: "floor.legend.seated", swatch: "bg-state-seated" },
  { tone: "overdue", labelKey: "floor.legend.overdue", swatch: "bg-state-over" },
];

// Room elements have no area of their own: with one area shown, those near its tables stay.
const NEAR = 96;

function itemsNear(items: CanvasItem[], tables: CanvasTable[]): CanvasItem[] {
  return items.filter((item) => {
    const left = Math.min(...tables.map((table) => table.posX)) - NEAR;
    const right = Math.max(...tables.map((table) => table.posX)) + NEAR;
    const top = Math.min(...tables.map((table) => table.posY)) - NEAR;
    const bottom = Math.max(...tables.map((table) => table.posY)) + NEAR;
    return item.posX >= left && item.posX + item.width <= right + NEAR && item.posY >= top && item.posY + item.height <= bottom + NEAR;
  });
}

/** The legend over the plan, and the people seated. */
function FloorLegend({ tables }: { tables: CanvasTable[] }) {
  const t = useT();
  const { counts, closed, covers } = roomCounts(tables);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      {/* The key to the colours, as a count of each: "8 free, 2 late". Every state is always listed, so it stays put.
          On a phone it is one line that scrolls sideways rather than two that push the tables down. */}
      <ul
        className="flex items-center gap-x-3.5 gap-y-1.5 text-sm max-sm:w-full max-sm:overflow-x-auto max-sm:pr-6 max-sm:whitespace-nowrap max-sm:scroll-fade-x max-sm:text-[0.8125rem] max-sm:[scrollbar-width:none] sm:flex-wrap"
        data-testid="floor-legend"
        aria-label={t("floor.legend.label")}
      >
        {LEGEND.map(({ tone, labelKey, swatch }) => {
          const count = counts.get(tone) ?? 0;
          return (
            <li key={tone} data-tone={tone} className={cn("inline-flex shrink-0 items-center gap-1.5", count === 0 && "text-muted-foreground")}>
              <span aria-hidden="true" className={cn("size-3.5 shrink-0 rounded-[5px]", swatch)} />
              <Ticker value={count} className="font-semibold tabular-nums" />
              <span>{t(labelKey)}</span>
            </li>
          );
        })}
        {closed > 0 && (
          <li data-tone="closed" className="inline-flex shrink-0 items-center gap-1.5">
            <span aria-hidden="true" className="size-3.5 shrink-0 rounded-[5px] border border-dashed border-foreground/60 bg-muted" />
            <span className="font-semibold tabular-nums">{closed}</span>
            <span>{t("floor.legend.closed", { count: closed })}</span>
          </li>
        )}
      </ul>
      <span className="text-sm text-muted-foreground tabular-nums max-sm:hidden">{t("floor.seatedCovers", { count: covers })}</span>
    </div>
  );
}

/** The areas of the room, as chips: one shown at a time, or all of them. */
function AreaChips({
  areas,
  tables,
  shown,
  onChange,
}: {
  areas: string[];
  tables: CanvasTable[];
  shown: string | null;
  onChange: (area: string | null) => void;
}) {
  const t = useT();
  return (
    <FilterChips
      label={t("floor.area.label")}
      data-testid="floor-areas"
      className="-mx-1 gap-1.5 px-1 pb-0.5"
      // An empty value stands for every area: an area always has a name.
      value={shown ?? ""}
      onChange={(zone) => onChange(zone || null)}
      options={[null, ...areas].map((zone) => ({
        value: zone ?? "",
        label: <span className="inline-block first-letter:uppercase">{zone ?? t("floor.area.all")}</span>,
        count: zone === null ? tables.length : tables.filter((table) => table.zone === zone).length,
      }))}
    />
  );
}

/** The room at the chosen instant: what each table is doing, by color, and the actions on it. */
export function FloorRoom({
  venueId,
  tables,
  bookingTables,
  items,
  availabilityError,
  loading,
  error,
  retrying,
  onRetry,
  onSeat,
  onMove,
  onMoveRequest,
  onOpen,
  onQuickStatus,
  moving,
  highlight,
  banner,
}: FloorRoomProps) {
  const t = useT();
  const nav = useNavigation();
  const [area, setArea] = useState<string | null>(null);
  const areas = [...new Set(bookingTables.map((table) => table.zone).filter((zone): zone is string => Boolean(zone)))];
  // An area that no longer exists (the tables were renamed elsewhere) shows the whole room again.
  const shownArea = area !== null && areas.includes(area) ? area : null;
  const shownTables = shownArea === null ? bookingTables : bookingTables.filter((table) => table.zone === shownArea);
  const shownItems = shownArea === null ? items : itemsNear(items, shownTables);

  return (
    <section aria-labelledby="floor-room-title" data-testid="floor-room" className="min-w-0 scroll-mt-20 space-y-3 print:hidden">
      <h2 id="floor-room-title" className="sr-only">
        {t("floor.room.title")}
      </h2>

      {tables.length > 0 && <FloorLegend tables={shownTables} />}

      {areas.length > 1 && <AreaChips areas={areas} tables={bookingTables} shown={shownArea} onChange={setArea} />}

      {availabilityError && (
        <p role="status" className="text-sm text-destructive">{t("floor.planning.availabilityError")}</p>
      )}

      {banner}

      <AsyncContent
        loading={loading}
        error={error}
        retrying={retrying}
        onRetry={onRetry}
        what={t("floor.loadWhat")}
        empty={tables.length === 0}
        loadingContent={<Skeleton className="h-[480px] w-full" />}
        emptyContent={
          <EmptyState
            icon={ArmchairIcon}
            title={t("floor.empty.title")}
            description={t("floor.empty.description")}
            action={nav && canEditSetup(nav.role) && (
              <Button asChild className="mt-2">
                <AppLink href={viewHref("setup", "room")} onNavigate={() => nav.goTo("setup", "room")}>
                  {t("floor.empty.action")}
                </AppLink>
              </Button>
            )}
          />
        }
      >
        <FloorCanvas
          tables={shownTables}
          items={shownItems}
          mode="view"
          venueId={venueId}
          onSeat={onSeat}
          onMove={onMove}
          onMoveRequest={onMoveRequest}
          onOpen={onOpen}
          onQuickStatus={onQuickStatus}
          moving={moving}
          highlight={highlight}
        />
      </AsyncContent>
    </section>
  );
}
