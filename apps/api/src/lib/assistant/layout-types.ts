import type { LayoutsView } from "../layouts";

export type ExtraTable = LayoutsView["extraTables"][number];
export type TableRow = ExtraTable & { layoutOnly: boolean };
export type On = LayoutsView["on"];

/** Which part of the view the change is about, for the card. */
export interface LayoutSubject {
  kind: "now" | "planned" | "saved" | "removed" | "ended" | "dropped" | "undone";
  layoutId?: string;
  choiceId?: string;
}
export interface Refusal {
  ok: false;
  code: string;
  /** For the model: why, and what to do about it. The app has its own words for the codes. */
  message: string;
  details?: unknown;
}
export interface Proposed {
  ok: true;
  subject: LayoutSubject;
  was: LayoutsView;
  view: LayoutsView;
}
export type LayoutProposal = Proposed | Refusal;
export interface LayoutRequest {
  method: "put" | "post" | "delete";
  path: string;
  body: Record<string, unknown>;
}
export interface Plan {
  ok: true;
  request: LayoutRequest;
  subject: LayoutSubject;
}

export const refuse = (code: string, message: string, details?: unknown): Refusal => ({ ok: false, code, message, details });
/** There is nothing to do: the layouts are already as this would leave them. */
export const NOTHING_CHANGES = "nothing_changes";
