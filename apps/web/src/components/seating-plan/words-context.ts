import type { Translate } from "@/i18n";
import type { PlanRow } from "@/lib/seating-draft";

/** What the sentences about a plan need: the words for a party and for tables, and how a time is shown. */
export type WordsContext = {
  t: Translate;
  displayTime: (time: string) => string;
  byRef: Map<string, PlanRow>;
  name: (ref: string) => string;
  at: (ids: string[]) => string;
};
