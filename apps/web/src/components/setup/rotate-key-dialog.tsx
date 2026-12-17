import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n";
import { api } from "@/lib/api";
import { errorMessage, isApiError } from "@/lib/error-message";
import { toast } from "@/lib/toast";

/** Asks before the booking key is replaced, since every site that embeds the booking page with the old key stops working. */
export function RotateKeyDialog({ venueId, open, onOpenChange }: { venueId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const rotate = useMutation({
    mutationFn: () => api.rotateBookingKey(venueId),
    onSuccess: (settings) => {
      queryClient.setQueryData(["online-booking", venueId], settings);
      onOpenChange(false);
      toast.success(t("onlinebooking.rotated"));
    },
    onError: (err) => {
      onOpenChange(false);
      toast.error(
        isApiError(err, "forbidden")
          ? t("onlinebooking.rotateForbidden")
          : errorMessage(err, t("onlinebooking.rotateFailed")),
      );
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("onlinebooking.rotate.title")}</DialogTitle>
          <DialogDescription>{t("onlinebooking.rotate.description")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button variant="destructive" disabled={rotate.isPending} onClick={() => rotate.mutate()}>
            {rotate.isPending ? t("onlinebooking.rotating") : t("onlinebooking.rotateKey")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
