import type { ReactNode } from "react";
import { ArmchairIcon } from "lucide-react";
import { cn } from "cn";
import { EmptyState } from "@/components/empty-state";
import { AsyncContent } from "@/components/async-content";
import { canEditSetup, useNavigation } from "@/components/layout/navigation";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useT, type MessageKey } from "@/i18n";
import { useTimeDisplay } from "@/lib/time-format";
import type { FloorTable } from "@/lib/api";
import { FloorCanvas, toneOf, type CanvasItem, type CanvasTable, type TableTone } from "./floor-canvas";
import { FloorSkinToggle } from "./floor-skin-toggle";

interface FloorRoomProps {
  venueId: string;
  time: string;
  live: boolean;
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
  { tone: "free", labelKey: "floor.free", swatch: "border-wood-edge bg-tabletop" },
  { tone: "reserved", labelKey: "floor.occupied", swatch: "border-info bg-info-soft" },
  { tone: "late", labelKey: "floor.legend.late", swatch: "border-warning bg-warning-soft" },
  { tone: "seated", labelKey: "floor.legend.seated", swatch: "border-success bg-success-soft" },
  { tone: "overdue", labelKey: "floor.legend.overdue", swatch: "border-destructive bg-danger-soft" },
];

/** The room at the chosen instant: what each table is doing, by color, and the actions on it. */
export function FloorRoom({
  venueId,
  time,
  live,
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
  const displayTime = useTimeDisplay();
  const nav = useNavigation();
  const counts = new Map<TableTone, number>();
  for (const table of bookingTables) counts.set(toneOf(table), (counts.get(toneOf(table)) ?? 0) + 1);
  const soon = bookingTables.filter((table) => !table.occupied && table.next && table.bookable === false).length;
  const covers = tables.reduce((count, table) => count + (table.occupied ? (table.partySize ?? 0) : 0), 0);

  return (
    <section aria-labelledby="floor-room-title" data-testid="floor-room" className="min-w-0 scroll-mt-20 space-y-3 print:hidden">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div className="min-w-0">
          <h2 id="floor-room-title" className="font-display text-xl">{t("floor.room.title")}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground max-sm:hidden">
            {live ? t("floor.room.descriptionLive") : t("floor.room.description")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span data-testid="floor-selected-time" className="text-sm text-muted-foreground tabular-nums">
            {live ? t("floor.live.at", { time: displayTime(time) }) : t("floor.timeline.selected", { time: displayTime(time) })}
          </span>
          {tables.length > 0 && <FloorSkinToggle />}
        </div>
      </div>

      {tables.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 text-sm" data-testid="floor-legend">
          {LEGEND.filter(({ tone }) => tone === "free" || tone === "reserved" || (counts.get(tone) ?? 0) > 0 || (live && tone === "seated")).map(
            ({ tone, labelKey, swatch }) => (
              <span key={tone} className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className={cn("size-3.5 rounded-[5px] border-2", swatch)} />
                <span className="font-medium">{t(labelKey)}</span>
                <span className="text-muted-foreground tabular-nums">{counts.get(tone) ?? 0}</span>
              </span>
            ),
          )}
          {soon > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-3.5 rounded-[5px] border-2 border-dashed border-[oklch(0.45_0.15_255)] bg-tabletop" />
              <span className="font-medium">{t("floor.legend.soon")}</span>
              <span className="text-muted-foreground tabular-nums">{soon}</span>
            </span>
          )}
          {availabilityError && (
            <span role="status" className="text-destructive">{t("floor.planning.availabilityError")}</span>
          )}
          <span className="text-muted-foreground tabular-nums">{t("floor.seatedCovers", { count: covers })}</span>
        </div>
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
              <Button className="mt-2" onClick={() => nav.goTo("setup", "room")}>
                {t("floor.empty.action")}
              </Button>
            )}
          />
        }
      >
        <FloorCanvas
          tables={bookingTables}
          items={items}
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
