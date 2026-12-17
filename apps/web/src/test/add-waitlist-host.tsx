import { useState } from "react";
import { AddWaitlistDialog } from "@/components/waitlist/add-waitlist-dialog";

/** The dialog closes for real, as it does on the screen, so the toast under it can be used. */
export function AddWaitlistHost({ venueId, onClose }: { venueId: string; onClose: (open: boolean) => void }) {
  const [open, setOpen] = useState(true);
  return (
    <AddWaitlistDialog
      venueId={venueId}
      open={open}
      onOpenChange={(next) => {
        onClose(next);
        setOpen(next);
      }}
    />
  );
}
