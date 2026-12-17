import { errorMessage } from "@/lib/error-message";
import { useT } from "@/i18n";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PlusIcon } from "lucide-react";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { SettingsCard } from "./form-parts";
import { api, type ApiKey } from "@/lib/api";
import { CreateKeyDialog } from "./create-key-dialog";
import { KeyList } from "./key-list";

export function ApiKeysCard({ venueId, embedded }: { venueId: string; /** Inside a row of Extras, which shows the title. */ embedded?: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);

  const revoke = useMutation({
    mutationFn: (hash: string) => api.revokeVenueKey(venueId, hash),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["keys", venueId] });
      toast.success(t("setup.keys.revoked"));
    },
    onError: (err) => toast.error(errorMessage(err, t("setup.keys.revokeFailed"))),
    onSettled: () => setRevoking(null),
  });

  return (
    <SettingsCard
      title={t("setup.keys.title")}
      description={t("setup.keys.description")}
      embedded={embedded}
      action={
        <Button size="sm" onClick={() => setOpen(true)}>
          <PlusIcon className="size-4" /> {t("setup.keys.new")}
        </Button>
      }
    >
      <div>
        <KeyList venueId={venueId} onRevoke={setRevoking} />
      </div>
      <ConfirmDialog
        open={revoking !== null}
        title={revoking ? t("setup.keys.confirmTitle", { name: revoking.principal }) : t("setup.keys.confirmTitleFallback")}
        description={t("setup.keys.confirmDescription")}
        confirmLabel={t("setup.keys.confirmLabel")}
        keepLabel={t("setup.keys.keepLabel")}
        pending={revoke.isPending}
        onConfirm={() => revoking && revoke.mutate(revoking.hash)}
        onClose={() => setRevoking(null)}
      />
      <CreateKeyDialog venueId={venueId} open={open} onOpenChange={setOpen} />
    </SettingsCard>
  );
}
