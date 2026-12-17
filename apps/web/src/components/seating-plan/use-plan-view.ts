import { useState } from "react";
import { ALL_DAY } from "@/lib/seating-services";

/** Which dialog of the worksheet is open. */
export type PlanDialog = "add" | "list" | "review" | "discard" | "tables" | "table" | null;

/** What is on screen: parties or tables on a phone, one service or all, services folded shut, the party and the dialog that are open. */
export function usePlanView() {
  const [pane, setPane] = useState<"parties" | "tables">("parties");
  const [service, setService] = useState(ALL_DAY);
  const [folded, setFolded] = useState<string[]>([]);
  const [openRef, setOpenRef] = useState<string | null>(null);
  const [dialog, setDialog] = useState<PlanDialog>(null);
  const showAll = () => {
    setPane("parties");
    setService(ALL_DAY);
    setFolded([]);
  };
  return { pane, setPane, service, setService, folded, setFolded, openRef, setOpenRef, dialog, setDialog, showAll };
}

export type PlanView = ReturnType<typeof usePlanView>;
