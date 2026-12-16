import { errorMessage } from "@/lib/error-message";
import { useT } from "@/i18n";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/lib/toast";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LoadError } from "@/components/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { FloorCanvas } from "@/components/floor/floor-canvas";
import { useTables } from "@/hooks/use-tables";
import { useFloorItems } from "@/hooks/use-floor-items";
import { api, type FloorItem } from "@/lib/api";
import { FLOOR_ITEM_TYPES } from "@/lib/floor-item-types";

export function FloorEditor({ venueId }: { venueId: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data: tablesData, isPending, isError, error, isRefetching, refetch } = useTables(venueId);
  const { data: itemsData } = useFloorItems(venueId);
  const tables = tablesData?.tables ?? [];
  const items = itemsData?.items ?? [];

  const positionTable = useMutation({
    mutationFn: ({ tableId, layout }: { tableId: string; layout: { x?: number; y?: number; rotation?: number } }) =>
      api.updateTableLayout(venueId, tableId, layout),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tables", venueId] });
      void queryClient.invalidateQueries({ queryKey: ["floor", venueId] });
    },
  });

  const updateItem = useMutation({
    mutationFn: ({
      itemId,
      layout,
    }: {
      itemId: string;
      layout: { x?: number; y?: number; rotation?: number; width?: number; height?: number };
    }) => api.updateFloorItemLayout(venueId, itemId, layout),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["floor-items", venueId] });
    },
  });

  const addItem = useMutation({
    mutationFn: (body: { type: string; label: string; width: number; height: number }) =>
      api.addFloorItem(venueId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["floor-items", venueId] });
    },
    onError: (err) => toast.error(errorMessage(err, t("setup.floor.addFailed"))),
  });

  // A wall or a plant put back is a new item with the old one's size, label and place.
  const restoreItem = async (item: FloorItem) => {
    try {
      const before = new Set((queryClient.getQueryData<{ items: FloorItem[] }>(["floor-items", venueId])?.items ?? []).map((i) => i.id));
      const { items } = await api.addFloorItem(venueId, { type: item.type, label: item.label, width: item.width, height: item.height });
      const added = items.find((i) => !before.has(i.id)) ?? items[items.length - 1];
      if (added) await api.updateFloorItemLayout(venueId, added.id, { x: item.posX, y: item.posY, rotation: item.rotation });
      toast.success(t("undo.itemRestored"));
    } catch (err) {
      toast.error(errorMessage(err, t("undo.failed")));
    } finally {
      void queryClient.invalidateQueries({ queryKey: ["floor-items", venueId] });
    }
  };

  const deleteItem = useMutation({
    mutationFn: (itemId: string) => {
      const item = queryClient.getQueryData<{ items: FloorItem[] }>(["floor-items", venueId])?.items.find((i) => i.id === itemId);
      return api.deleteFloorItem(venueId, itemId).then(() => item);
    },
    onSuccess: (item) => {
      void queryClient.invalidateQueries({ queryKey: ["floor-items", venueId] });
      toast.success(t("undo.itemDeleted"), item ? { action: { label: t("common.undo"), onClick: () => void restoreItem(item) } } : undefined);
    },
    onError: (err) => toast.error(errorMessage(err, t("setup.removeFailed"))),
  });

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="min-w-0">
          <CardTitle>{t("setup.floor.title")}</CardTitle>
          <CardDescription>{t("setup.floor.description")}</CardDescription>
        </div>
        <Select
          onValueChange={(type) => {
            const cfg = FLOOR_ITEM_TYPES[type];
            if (cfg) addItem.mutate({ type, label: cfg.label, width: cfg.width, height: cfg.height });
          }}
        >
          <SelectTrigger className="w-full sm:w-[11.25rem] max-w-full" aria-label={t("setup.floor.addElement")}>
            <SelectValue placeholder={t("setup.floor.addElement")} />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(FLOOR_ITEM_TYPES).map(([type, cfg]) => (
              <SelectItem key={type} value={type}>
                {cfg.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <Skeleton className="h-[480px] w-full" />
        ) : isError && !tablesData ? (
          <LoadError compact what={t("setup.tables.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />
        ) : (
          <FloorCanvas
            tables={tables}
            items={items}
            mode="edit"
            onTableUpdate={(tableId, layout) => positionTable.mutate({ tableId, layout })}
            onItemUpdate={(itemId, layout) => updateItem.mutate({ itemId, layout })}
            onDeleteItem={(itemId) => deleteItem.mutate(itemId)}
          />
        )}
      </CardContent>
    </Card>
  );
}
