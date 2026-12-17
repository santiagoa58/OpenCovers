import { useState } from "react";
import { ALL_DAY } from "@/lib/seating-services";

/** Which dialog of the worksheet is open. */
export type PlanDialog = "add" | "list" | "review" | "discard" | "tables" | "table" | null;

/** The views of the day: the list of parties, the tables over the day, and the room at one time. */
export type PlanPane = "parties" | "schedule" | "room";

/**
 * What is on screen: the view, one service or all, services folded shut, the party and the dialog that are open, and
 * what the schedule and the room share: the time looked at, the party picked out and the table pointed at.
 */
export function usePlanView() {
  const [pane, setPane] = useState<PlanPane>("parties");
  const [service, setService] = useState(ALL_DAY);
  const [folded, setFolded] = useState<string[]>([]);
  const [openRef, setOpenRef] = useState<string | null>(null);
  const [dialog, setDialog] = useState<PlanDialog>(null);
  /** Minutes of the day; null until the person moves it, so it starts where the most guests are. */
  const [at, setAt] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [table, setTable] = useState<string | null>(null);
  const showAll = () => {
    setPane("parties");
    setService(ALL_DAY);
    setFolded([]);
  };
  return {
    ...{ pane, setPane, service, setService, folded, setFolded, openRef, setOpenRef, dialog, setDialog, showAll },
    ...{ at, setAt, selected, setSelected, table, setTable },
  };
}

export type PlanView = ReturnType<typeof usePlanView>;
