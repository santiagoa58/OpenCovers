import type { LayoutsView } from "../layouts";
import { localDateTime } from "../time";
import { quoted } from "./layout-changes";
import { refuse, type LayoutRequest, type Refusal, type TableRow } from "./layout-types";
import type { VenueAnswer, VenueApi } from "./venue-api";
import { list, record } from "./views";

/** The venue's API, and the time zone of its restaurant, which is how the model is told of times. */
export interface LayoutContext {
  api: VenueApi;
  timezone: string;
}

/** "2026-12-20 23:30", in the restaurant's time. */
export function localTime(timezone: string, iso: string): string {
  const at = localDateTime(new Date(iso), timezone);
  return `${at.date} ${at.time}`;
}

function refusalMessage(code: string, details: unknown): string {
  if (code === "layouts_changed") {
    const { by } = record(details);
    return `The layouts changed after you read them${by ? `, by ${JSON.stringify(by)}` : ""}. Nothing was applied. Read getLayouts again and work from what it says now.`;
  }
  if (code === "invalid_request") return "The app does not take this change. Check that the time is still to come and that every table and layout is there.";
  return "The change could not be checked. Try again, or tell the person that it did not work.";
}

export function refusalOf({ code, details }: Extract<VenueAnswer, { ok: false }>): Refusal {
  return refuse(code, refusalMessage(code, details), details);
}

export async function readLayouts({ api }: LayoutContext, at: { date?: string; time?: string } = {}): Promise<{ ok: true; view: LayoutsView } | Refusal> {
  const answer = await api.get("/layouts", at);
  return answer.ok ? { ok: true, view: answer.data as LayoutsView } : refusalOf(answer);
}

export async function readTables({ api }: LayoutContext): Promise<{ ok: true; tables: TableRow[] } | Refusal> {
  const answer = await api.get("/tables");
  if (!answer.ok) return refusalOf(answer);
  return {
    ok: true,
    tables: list(record(answer.data).tables).map((raw) => {
      const row = raw as Omit<TableRow, "layoutOnly"> & { layoutOnly?: true };
      return { id: row.id, name: row.name, seats: row.seats, zone: row.zone, shape: row.shape, posX: row.posX, posY: row.posY, rotation: row.rotation, layoutOnly: row.layoutOnly === true };
    }),
  };
}

export const sendRequest = ({ api }: LayoutContext, { method, path, body }: LayoutRequest, toolCallId: string) => api[method](path, toolCallId, body);

export const layoutName = (view: LayoutsView, layoutId: string | null) => view.layouts.find((layout) => layout.id === layoutId)?.name ?? "normal";

export const noLayout = (view: LayoutsView, ref: string) =>
  refuse("layout_not_found", `No layout ${quoted([ref])}. ${view.layouts.length ? `There are ${quoted(view.layouts.map((layout) => layout.name))}.` : "There are none yet."}`);
