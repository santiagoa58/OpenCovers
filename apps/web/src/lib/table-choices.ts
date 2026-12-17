import type { Table, TableAvailability } from "@/lib/api";
import type { UnavailableTable } from "@/lib/error-message";

/** What a party can be given as one thing: a table, or the tables a floor layout joins, with the seats they have together. */
export interface TableChoice {
  /** The id of the table, or of the first one of a join. */
  id: string;
  name: string;
  seats: number;
  zone: string;
  /** The tables of a join. Left out, it is the one table. */
  members?: Pick<Table, "id" | "name" | "seats">[];
  /** The floor layout on at that time does not offer it. */
  unavailable?: TableAvailability["unavailable"];
}

export const membersOf = (choice: TableChoice) => choice.members ?? [choice];
export const idsOf = (choice: TableChoice) => membersOf(choice).map((table) => table.id);
export const isWhole = (choice: TableChoice, selected: string[]) => idsOf(choice).every((id) => selected.includes(id));

/**
 * The tables as they can be chosen at a time. `availability` knows the floor layout on then: which tables are closed,
 * which are one table together and which extra ones are in the room. An extra table that is not there is shown only to
 * a party that has it. `keeps` are the tables of a party that already sits: it stays there whatever the layout.
 */
export function tableChoices(tables: Table[], availability: TableAvailability[] | undefined, selected: string[], keeps: string[] = []): TableChoice[] {
  const entries = new Map((availability ?? []).map((entry) => [entry.id, entry]));
  const inJoin = new Set<string>();
  return tables.flatMap((table): TableChoice[] => {
    if (inJoin.has(table.id)) return [];
    const entry = entries.get(table.id);
    if (table.layoutOnly && !entry) return extraTableChoice(table, availability, selected, keeps);
    if (entry?.joined) {
      const { joined } = entry;
      const members = tables.filter((other) => joined.tables.includes(other.id));
      for (const member of members) inJoin.add(member.id);
      return [{ id: table.id, name: members.map((member) => member.name).join(" + "), seats: joined.seats, zone: table.zone, members }];
    }
    const { id, name, seats, zone } = table;
    return [{ id, name, seats, zone, ...(entry?.unavailable && !keeps.includes(id) ? { unavailable: entry.unavailable } : {}) }];
  });
}

/** A table of another layout that this time does not have: only a party that already has it sees it, as closed. */
function extraTableChoice(table: Table, availability: TableAvailability[] | undefined, selected: string[], keeps: string[]): TableChoice[] {
  const { id, name, seats, zone } = table;
  if (!selected.includes(id)) return [];
  const gone = availability !== undefined && !keeps.includes(id);
  return [{ id, name, seats, zone, ...(gone ? { unavailable: { reason: "closed", until: null } } : {}) }];
}

/** The chosen tables the party cannot have then, and why: a closed one, or part of a join. */
export function unavailableChosen(choices: TableChoice[], selected: string[], keeps: string[] = []): UnavailableTable[] {
  return choices.flatMap((choice) => {
    const chosen = membersOf(choice).filter((table) => selected.includes(table.id) && !keeps.includes(table.id));
    const { unavailable } = choice;
    if (unavailable) return chosen.map(({ id, name }) => ({ id, name, reason: unavailable.reason, until: unavailable.until }));
    if (isWhole(choice, selected)) return [];
    return chosen.map(({ id, name }) => ({
      id,
      name,
      reason: "joined" as const,
      with: membersOf(choice)
        .filter((other) => other.id !== id)
        .map((other) => other.name),
      until: null,
    }));
  });
}

/** Seats of the chosen tables. Part of a join counts with its own seats. */
export function seatsOf(choices: TableChoice[], selected: string[]): number {
  return choices.reduce((sum, choice) => {
    if (isWhole(choice, selected)) return sum + choice.seats;
    return sum + membersOf(choice).reduce((own, table) => own + (selected.includes(table.id) ? table.seats : 0), 0);
  }, 0);
}

/** The chosen tables in the order they were chosen, those of a join as one. */
function chosenGroups(choices: TableChoice[], selected: string[]): string[][] {
  const groups = new Map<string, string[]>();
  for (const id of selected) {
    const key = choices.find((choice) => idsOf(choice).includes(id))?.id ?? id;
    groups.set(key, [...(groups.get(key) ?? []), id]);
  }
  return [...groups.values()];
}

const without = (selected: string[], ids: string[]) => selected.filter((id) => !ids.includes(id));

/**
 * The chosen tables without the ones the party can do without. It looks from the last one chosen back to the first
 * and drops a table whenever the others still seat everyone, so the first choices are the ones that stay.
 */
export function trimTables(choices: TableChoice[], selected: string[], partySize: number): string[] {
  if (!(partySize > 0)) return selected;
  let kept = selected;
  for (const group of chosenGroups(choices, selected).reverse()) {
    const rest = without(kept, group);
    if (rest.length > 0 && seatsOf(choices, rest) >= partySize) kept = rest;
  }
  return kept;
}

/**
 * What a tap on a table does to the choice. Combining tables is only for a party that does not fit yet: while the
 * chosen tables are too small the tapped one is added, and once they seat everyone it takes the place of the last
 * one chosen, so a party of two cannot end up holding five tables. A table added to ones that were too small can
 * make an earlier one unnecessary (a table for six after a table for two): that one is let go, oldest first. A tap
 * on a chosen table drops it. Tables that a layout joins are one table here: they come and go together.
 */
export function tapTable(choices: TableChoice[], selected: string[], id: string, partySize: number): string[] {
  const tapped = choices.find((choice) => choice.id === id);
  if (!tapped) return selected;
  const ids = idsOf(tapped);
  const others = without(selected, ids);
  if (isWhole(tapped, selected)) return others;
  const groups = chosenGroups(choices, others);
  if (groups.length > 0 && seatsOf(choices, others) >= partySize) return [...groups.slice(0, -1).flat(), ...ids];
  let next = [...others, ...ids];
  if (!(partySize > 0)) return next;
  for (const earlier of groups) {
    const rest = without(next, earlier);
    if (seatsOf(choices, rest) >= partySize) next = rest;
  }
  return next;
}

/**
 * The tables a host would pick for this party: the smallest free table that seats everyone or, when no single
 * table does, the fewest free tables of one zone that do (the largest first). Empty when the free tables cannot
 * seat the party.
 */
export function bestFit(choices: TableChoice[], partySize: number, taken: ReadonlySet<string> = new Set()): string[] {
  if (!(partySize > 0)) return [];
  const free = choices.filter((choice) => !choice.unavailable && !idsOf(choice).some((id) => taken.has(id)));
  const single = free.filter((choice) => choice.seats >= partySize).sort((a, b) => a.seats - b.seats || a.name.localeCompare(b.name))[0];
  if (single) return idsOf(single);
  const combine = (pool: TableChoice[]): TableChoice[] | null => {
    const picked: TableChoice[] = [];
    let seats = 0;
    for (const choice of [...pool].sort((a, b) => b.seats - a.seats || a.name.localeCompare(b.name))) {
      if (seats >= partySize) break;
      picked.push(choice);
      seats += choice.seats;
    }
    return seats >= partySize ? picked : null;
  };
  const zones = [...new Set(free.map((choice) => choice.zone || ""))];
  const options = zones
    .map((zone) => combine(free.filter((choice) => (choice.zone || "") === zone)))
    .filter((option): option is TableChoice[] => option !== null);
  const spare = (option: TableChoice[]) => option.reduce((sum, choice) => sum + choice.seats, 0) - partySize;
  options.sort((a, b) => a.length - b.length || spare(a) - spare(b));
  return (options[0] ?? combine(free) ?? []).flatMap(idsOf);
}
