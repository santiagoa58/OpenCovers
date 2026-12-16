import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { LoadError } from "@/components/load-error";
import { Pill } from "@/components/pill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useServices } from "@/hooks/use-services";
import { useT } from "@/i18n";
import { api, type Service } from "@/lib/api";
import { errorMessage } from "@/lib/error-message";
import { useTimeDisplay } from "@/lib/time-format";
import { toast } from "@/lib/toast";
import { formatDays } from "@/lib/weekdays";
import { ANCHOR } from "./form-anchor";
import { RowActions } from "./row-actions";
import { ServiceFormDialog } from "./service-form-dialog";

function ServiceRow({ service, canEdit, onEdit, onRemove }: { service: Service; canEdit: boolean; onEdit: () => void; onRemove: () => void }) {
  const displayTime = useTimeDisplay();
  return (
    <li className="flex items-center justify-between gap-3 py-3 max-xs:flex-wrap">
      <div className="min-w-0">
        <div className="truncate font-medium first-letter:uppercase">{service.name}</div>
        <div className="text-sm text-muted-foreground">{formatDays(service.days)}</div>
      </div>
      <div className="flex items-center gap-2 max-xs:w-full max-xs:justify-between">
        <Pill tone="info">
          {displayTime(service.openStart)}–{displayTime(service.openEnd)}
        </Pill>
        {canEdit && <RowActions label={service.name} onEdit={onEdit} onRemove={onRemove} />}
      </div>
    </li>
  );
}

function ServiceList({ venueId, canEdit, onEdit, onRemove }: {
  venueId: string;
  canEdit: boolean;
  onEdit: (service: Service) => void;
  onRemove: (service: Service) => void;
}) {
  const t = useT();
  const { data, isPending, error, isRefetching, refetch } = useServices(venueId);
  const services = data?.services ?? [];
  if (isPending) return <Skeleton className="h-24 w-full" />;
  if (!data) return <LoadError compact what={t("setup.services.loadWhat")} error={error} retrying={isRefetching} onRetry={() => void refetch()} />;
  if (services.length === 0) return <p className="text-sm text-muted-foreground">{t(canEdit ? "setup.services.empty" : "layout.hours.none.ask")}</p>;
  return (
    <ul className="-my-2 divide-y">
      {services.map((sv) => (
        <ServiceRow key={sv.name} service={sv} canEdit={canEdit} onEdit={() => onEdit(sv)} onRemove={() => onRemove(sv)} />
      ))}
    </ul>
  );
}

/** Removing a service, with an Undo in the notice that follows. */
function useRemoveService(venueId: string, onSettled: () => void) {
  const t = useT();
  const queryClient = useQueryClient();

  const refreshServices = () => {
    for (const key of ["services", "availability", "pacing"]) {
      void queryClient.invalidateQueries({ queryKey: [key, venueId] });
    }
  };

  // The service goes back as the list gave it, party limits included, so nothing of it is lost.
  const restore = async (service: Service) => {
    try {
      await api.upsertService(venueId, service);
      toast.success(t("undo.serviceRestored", { name: service.name }));
    } catch (err) {
      toast.error(errorMessage(err, t("undo.failed")));
    } finally {
      refreshServices();
    }
  };

  return useMutation({
    mutationFn: (service: Service) => api.deleteService(venueId, service.name),
    onSuccess: (_answer, service) => {
      refreshServices();
      toast.success(t("undo.serviceDeleted", { name: service.name }), {
        action: { label: t("common.undo"), onClick: () => void restore(service) },
      });
    },
    onError: (err) => toast.error(errorMessage(err, t("setup.removeFailed"))),
    onSettled,
  });
}

export function ServicesSection({ venueId, canEdit }: { venueId: string; canEdit: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Service | null>(null);
  const [removing, setRemoving] = useState<Service | null>(null);
  const remove = useRemoveService(venueId, () => setRemoving(null));

  return (
    <Card id="settings-services" className={ANCHOR}>
      <CardHeader className="flex items-center justify-between gap-4 max-xs:flex-col max-xs:items-start">
        <div>
          <CardTitle>{t("setup.services.title")}</CardTitle>
          <CardDescription>{t("setup.services.description")}</CardDescription>
        </div>
        {canEdit && (
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <PlusIcon className="size-4" /> {t("setup.services.add")}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <ServiceList
          venueId={venueId}
          canEdit={canEdit}
          onEdit={(service) => {
            setEditing(service);
            setOpen(true);
          }}
          onRemove={setRemoving}
        />
      </CardContent>
      <ConfirmDialog
        open={removing !== null}
        title={removing ? t("setup.services.confirmTitle", { name: removing.name }) : t("setup.services.confirmTitleFallback")}
        description={t("setup.services.confirmDescription")}
        confirmLabel={t("setup.services.confirmLabel")}
        keepLabel={t("setup.services.keepLabel")}
        pending={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
        onClose={() => setRemoving(null)}
      />
      <ServiceFormDialog venueId={venueId} open={open} onOpenChange={setOpen} initial={editing} />
    </Card>
  );
}
