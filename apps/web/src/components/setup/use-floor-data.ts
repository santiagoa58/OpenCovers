import { useMemo } from "react";
import { useFloorItems } from "@/hooks/use-floor-items";
import { useTables } from "@/hooks/use-tables";
import type { MessageKey } from "@/i18n";
import { applyDraft, countChanges, EMPTY_DRAFT, pruneDraft, useFloorDraftStore } from "./floor-draft";

const TABLES_LOAD_WHAT: MessageKey = "setup.tables.loadWhat";
const FLOOR_LOAD_WHAT: MessageKey = "floor.loadWhat";

/** What the plan shows: the tables and pieces that are saved, and the draft laid over them while the floor is arranged. */
export function useFloorData(venueId: string, readOnly: boolean) {
  const tablesQuery = useTables(venueId);
  const itemsQuery = useFloorItems(venueId);
  // The normal plan: extra tables are placed in the layouts that use them.
  const tables = useMemo(() => tablesQuery.data?.tables.filter((table) => !table.layoutOnly), [tablesQuery.data]);
  const items = itemsQuery.data?.items;
  const ready = tables !== undefined && items !== undefined;
  const tablesFailed = tablesQuery.isError && !tables;
  const itemsFailed = itemsQuery.isError && !items;
  const failedQuery = tablesFailed ? tablesQuery : itemsQuery;
  const loadError = tablesFailed || itemsFailed
    ? {
        what: tablesFailed ? TABLES_LOAD_WHAT : FLOOR_LOAD_WHAT,
        error: failedQuery.error,
        retrying: failedQuery.isRefetching,
        retry: () => void failedQuery.refetch(),
      }
    : null;

  const session = useFloorDraftStore((state) => state.sessions[venueId]);
  const arranging = session !== undefined && !readOnly;
  const draft = useMemo(
    () => (session && ready ? pruneDraft(session.draft, tables, items) : (session?.draft ?? EMPTY_DRAFT)),
    [session, ready, tables, items],
  );
  const shown = useMemo(() => applyDraft(draft, tables ?? [], items ?? []), [draft, tables, items]);
  return { tables, items, ready, loadError, session, arranging, draft, count: countChanges(draft), shown };
}
