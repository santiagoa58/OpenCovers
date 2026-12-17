import type { Reservation } from "@/lib/api";
import type { Member, NewParty, Plan, PlanRow } from "@/lib/seating-draft";

/**
 * Parties that sit at one table become one party (ADR-0035): one reservation with everybody's guests, named after all
 * of them. A party the plan adds and a reservation that is already saved are joined alike: a saved one is replaced by
 * the joined party when the plan is saved. The plan keeps who is in the party, and so does the reservation once it is
 * saved, so "Separate" gives each one back at any time.
 */

const NAME_MAX = 200;
const NOTE_MAX = 500;
const JOINED = "joined-";
/** Between the names of the people of a joined party, and between their notes. */
const SEPARATOR = " · ";

/** Names or notes in one line, cut to what a reservation holds. */
function joinedText(parts: string[], max: number): string {
  const text = parts.filter((part) => part.trim() !== "").join(SEPARATOR);
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** A new party as one of the members of a joined one. */
function memberOf(party: NewParty): Member[] {
  if (party.members) return party.members;
  const { tables: _tables, pinned: _pinned, members: _members, byHand: _byHand, ...member } = party;
  return [member];
}

/** A saved reservation as one of the members of a joined party. */
const savedMember = (row: PlanRow, stored: Reservation): Member => ({
  clientId: stored.id,
  version: stored.version,
  name: row.name,
  ...(row.contact ? { contact: row.contact } : {}),
  ...(row.note ? { note: row.note } : {}),
  time: row.time,
  partySize: row.partySize,
  stay: row.stay,
});

/** The ref of the party `refs` are joined into. */
export const joinedRef = (refs: string[]) => {
  const first = refs[0] ?? "";
  return first.startsWith(JOINED) ? first : `${JOINED}${first}`;
};

/** The parties as one, at `tables`. It arrives when they all do: the plan joins only parties of one time. */
function joinedParty(clientId: string, members: Member[], tables: string[]): NewParty {
  const stays = members.flatMap((member) => (member.stay === undefined ? [] : [member.stay]));
  const note = joinedText(
    members.map((member) => member.note ?? ""),
    NOTE_MAX,
  );
  return {
    clientId,
    name: joinedText(
      members.map((member) => member.name),
      NAME_MAX,
    ),
    time: members[0]?.time ?? "",
    partySize: members.reduce((sum, member) => sum + member.partySize, 0),
    ...(stays.length ? { stay: Math.max(...stays) } : {}),
    ...(note ? { note } : {}),
    tables,
    members,
  };
}

/**
 * Join the parties of `refs` into one at `tables`, as one step: `rows` is the day as the plan leaves it. Anything else
 * than parties of one time that may be joined is left as it is.
 */
export function joinParties(plan: Plan, rows: PlanRow[], refs: string[], tables: string[], byHand = false): Plan {
  const parties = refs.flatMap((ref) => rows.filter((row) => row.ref === ref && joinable(row)));
  if (parties.length < 2 || new Set(parties.map((row) => row.time)).size > 1) return plan;
  const added = new Map(plan.added.map((party) => [party.clientId, party]));
  const members = parties.flatMap((row) => {
    const party = added.get(row.ref);
    if (party) return memberOf(party);
    if (!row.stored) return [];
    // A saved joined party goes in as the people it is made of.
    return row.members.length ? row.members : [savedMember(row, row.stored)];
  });
  const split = Object.fromEntries(parties.flatMap((row) => (row.stored && row.members.length ? [[row.ref, row.stored.version]] : [])));
  const kept = byHand || parties.some((row) => added.get(row.ref)?.byHand);
  const joined: NewParty = { ...joinedParty(joinedRef(refs), members, tables), ...(kept ? { byHand: true } : {}) };
  const first = plan.added.findIndex((party) => refs.includes(party.clientId));
  const rest = plan.added.filter((party) => !refs.includes(party.clientId));
  const at = first < 0 ? rest.length : first;
  // A saved party that is replaced holds no edit of its own any more.
  const edits = Object.fromEntries(Object.entries(plan.edits).filter(([id]) => !refs.includes(id)));
  return { ...plan, ...taken(plan, split), edits, added: [...rest.slice(0, at), joined, ...rest.slice(at)] };
}

/** The saved joined parties the plan has taken apart, with `more` of them. */
const taken = (plan: Plan, more: Record<string, number>) => (Object.keys(more).length ? { split: { ...plan.split, ...more } } : {});

/** The members of a joined party, each a party of its own without a table. One that is saved is on the day as it is saved. */
const onTheirOwn = (members: Member[]) =>
  members.flatMap((member): NewParty[] => {
    if (member.version) return [];
    const { version: _version, ...fields } = member;
    return [{ ...fields, tables: [] }];
  });

/**
 * Every member of the joined party `ref` back on its own: `rows` is the day as the plan leaves it. A saved joined
 * party is replaced by its members when the plan is saved.
 */
export function separateParty(plan: Plan, rows: PlanRow[], ref: string): Plan {
  const party = plan.added.find((one) => one.clientId === ref);
  if (party?.members) return { ...plan, added: plan.added.flatMap((one) => (one.clientId === ref ? onTheirOwn(party.members ?? []) : [one])) };
  const row = rows.find((one) => one.ref === ref);
  if (!(row?.stored && row.members.length && !row.seated && row.elsewhere === null)) return plan;
  const edits = Object.fromEntries(Object.entries(plan.edits).filter(([id]) => id !== ref));
  return { ...plan, ...taken(plan, { [ref]: row.stored.version }), edits, added: [...plan.added, ...onTheirOwn(row.members)] };
}

/**
 * Every party the plan joined to share a table, back as its members without a table: the seating rules changed, so who
 * shares is worked out again. What the person joined themselves stays together.
 */
export const separateShared = (plan: Plan, rows: PlanRow[]): Plan =>
  rows.filter((row) => row.members.length > 0 && !row.byHand).reduce((next, row) => separateParty(next, rows, row.ref), plan);

/** A party that may be joined at all: one that is not at its table yet. */
export function joinable(row: PlanRow): boolean {
  return !row.seated && row.elsewhere === null && (!row.stored || row.stored.status === "booked");
}

/** The parties `row` may be joined with by hand: of the same time, and not kept apart from it. */
export function joinableWith(row: PlanRow, rows: PlanRow[], apart: (a: string, b: string) => boolean): PlanRow[] {
  if (!joinable(row)) return [];
  return rows.filter((other) => other.ref !== row.ref && joinable(other) && other.time === row.time && !apart(row.ref, other.ref));
}
