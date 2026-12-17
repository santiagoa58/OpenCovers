import type { Member, NewParty, Plan, PlanRow } from "@/lib/seating-draft";

/**
 * Parties that sit at one table become one party (ADR-0035): one reservation with everybody's guests, named after all
 * of them. Only parties the plan adds are joined, and only while the plan is a draft: it keeps who is in the party, so
 * Undo or "Separate" gives each one back as it was added. Once saved, it is an ordinary reservation.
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

/** The ref of the party `refs` are joined into. */
export const joinedRef = (refs: string[]) => {
  const first = refs[0] ?? "";
  return first.startsWith(JOINED) ? first : `${JOINED}${first}`;
};

/** The parties as one, at `tables`. It arrives when they all do: the plan joins only parties of one time. */
function joinedParty(clientId: string, parties: NewParty[], tables: string[]): NewParty {
  const members = parties.flatMap(memberOf);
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

/** Join the parties of `refs` into one at `tables`, as one step. Anything else than new parties of one time is left as it is. */
export function joinParties(plan: Plan, refs: string[], tables: string[], byHand = false): Plan {
  const parties = plan.added.filter((party) => refs.includes(party.clientId));
  if (parties.length < 2 || new Set(parties.map((party) => party.time)).size > 1) return plan;
  const kept = byHand || parties.some((party) => party.byHand);
  const joined: NewParty = { ...joinedParty(joinedRef(refs), parties, tables), ...(kept ? { byHand: true } : {}) };
  const at = plan.added.findIndex((party) => refs.includes(party.clientId));
  const rest = plan.added.filter((party) => !refs.includes(party.clientId));
  return { ...plan, added: [...rest.slice(0, at), joined, ...rest.slice(at)] };
}

/** Every member of a joined party back on its own, without a table. */
export function separateParty(plan: Plan, ref: string): Plan {
  const party = plan.added.find((one) => one.clientId === ref);
  if (!party?.members) return plan;
  const own = party.members.map((member): NewParty => ({ ...member, tables: [] }));
  return { ...plan, added: plan.added.flatMap((one) => (one.clientId === ref ? own : [one])) };
}

/**
 * Every party the plan joined to share a table, back as its members without a table: the seating rules changed, so who
 * shares is worked out again. What the person joined themselves stays together.
 */
export const separateShared = (plan: Plan): Plan =>
  plan.added.filter((party) => party.members && !party.byHand).reduce((next, party) => separateParty(next, party.clientId), plan);

/** A party that may be joined at all: a new one nobody writes to, since a joined party has no one address. */
const joinable = (row: PlanRow) => !row.stored && row.contact === "";

/** The new parties `row` may be joined with by hand: of the same time, and not kept apart from it. */
export function joinableWith(row: PlanRow, rows: PlanRow[], apart: (a: string, b: string) => boolean): PlanRow[] {
  if (!joinable(row)) return [];
  return rows.filter((other) => other.ref !== row.ref && joinable(other) && other.time === row.time && !apart(row.ref, other.ref));
}
