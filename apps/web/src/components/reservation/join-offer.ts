import { currentLocale } from "@/i18n";
import { ApiError, type Table } from "@/lib/api";

/** Free neighbouring tables the engine says could be joined for a party no single table seats, named as people read them. */
export interface JoinOffer {
  tableIds: string[];
  /** "T4 and T5". */
  names: string;
  /** The area they are in, or "" when the venue has none. */
  area: string;
}

/**
 * The tables a `no_suitable_table` refusal says could be joined (`details.joinable`, table ids), or null when it names
 * none or one that the venue's tables do not know. Joining is the person's choice: nothing is booked from this.
 */
export function joinOffer(err: unknown, tables: Table[]): JoinOffer | null {
  if (!(err instanceof ApiError) || err.code !== "no_suitable_table") return null;
  const ids = err.details?.joinable;
  if (!Array.isArray(ids) || ids.length < 2) return null;
  const named = ids.map((id) => tables.find((table) => table.id === id));
  const known = named.filter((table): table is Table => table !== undefined);
  if (known.length !== ids.length) return null;
  const names = known.map((table) => table.name);
  return {
    tableIds: known.map((table) => table.id),
    names: new Intl.ListFormat(currentLocale(), { type: "conjunction" }).format(names),
    area: known[0]?.zone && known.every((table) => table.zone === known[0]?.zone) ? known[0].zone : "",
  };
}
