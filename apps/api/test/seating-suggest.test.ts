import { describe, expect, it } from "vitest";
import { SEAT_FIRST, suggestTables, type SeatFirst, type SuggestParty, type SuggestTable, type Taken } from "../src/lib/seating-suggest";
import { must } from "./must";

const HOUR = 3_600_000;
const table = (name: string, seats: number, zone = ""): SuggestTable => ({ id: name.toLowerCase(), name, seats, zone });
const party = (ref: string, size: number, at: number, tables: string[] = [], extra: Partial<SuggestParty> = {}): SuggestParty =>
  ({ ref, size, start: at * HOUR, end: (at + 2) * HOUR, zone: "", tables, fixed: false, ...extra });
const answer = (...args: Parameters<typeof suggestTables>) => Object.fromEntries(suggestTables(...args).tables);

function sequence(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return Math.floor((state / 2147483648) * below);
  };
}

const clash = (a: SuggestParty, b: SuggestParty) => a.start < b.end && b.start < a.end;

/** The leading numbers of a score: what the person chose to seat first, or the groups from the biggest down. */
function firstScores(seatFirst: SeatFirst, { guests, parties, bySize }: { guests: number; parties: number; bySize: number[] }): number[] {
  if (seatFirst === "most_guests") return [guests, parties];
  return seatFirst === "most_parties" ? [parties, guests] : bySize;
}

/** What a placement is worth, worked out apart from the code under test. Smaller is better, first number first. */
function score(parties: SuggestParty[], tables: SuggestTable[], placed: Record<string, string[]>, seatFirst: SeatFirst): number[] {
  const free = parties.filter((p) => !p.fixed);
  const out = free.filter((p) => placed[p.ref].length === 0);
  const guests = out.reduce((sum, p) => sum + p.size, 0);
  const sizes = [...new Set(free.map((p) => p.size))].sort((a, b) => b - a);
  const first = firstScores(seatFirst, { guests, parties: out.length, bySize: sizes.map((size) => out.filter((p) => p.size === size).length) });
  const seated = free.filter((p) => placed[p.ref].length > 0);
  const seats = (ids: string[]) => ids.reduce((sum, id) => sum + must(tables.find((t) => t.id === id)).seats, 0);
  return [
    ...first,
    seated.filter((p) => [...placed[p.ref]].sort().join() !== [...p.tables].sort().join()).length,
    seated.reduce((sum, p) => sum + placed[p.ref].length - 1, 0),
    seated.reduce((sum, p) => sum + seats(placed[p.ref]) - p.size, 0),
  ];
}
const less = (a: number[], b: number[]) => {
  const i = a.findIndex((value, k) => value !== b[k]);
  return i >= 0 && a[i] < b[i];
};

/** The best score of every allowed placement, by trying them all. */
function bruteForce(parties: SuggestParty[], tables: SuggestTable[], taken: Taken[], seatFirst: SeatFirst): number[] {
  const subsets = Array.from({ length: 1 << tables.length }, (_, mask) => tables.filter((_, i) => mask & (1 << i)).map((t) => t.id));
  const free = parties.filter((p) => !p.fixed);
  const busy = (p: SuggestParty, id: string) =>
    taken.some((t) => t.tableId === id && t.start < p.end && p.start < t.end) ||
    parties.some((o) => o.fixed && clash(o, p) && o.tables.includes(id));
  const seats = (ids: string[]) => ids.reduce((sum, id) => sum + must(tables.find((t) => t.id === id)).seats, 0);
  const valid = (p: SuggestParty) =>
    p.tables.length > 0 && seats(p.tables) >= p.size && !p.tables.some((id) => busy(p, id)) &&
    !free.some((o) => o !== p && clash(o, p) && o.tables.some((id) => p.tables.includes(id)));
  // A party is given one table, or keeps the tables it was sent with: tables are never joined by the suggestion.
  const allowed = (p: SuggestParty, set: string[]) => set.length === 1 || set.join() === [...p.tables].sort().join();
  const options = free.map((p) => subsets.filter((set) =>
    set.length === 0 ? !valid(p) : allowed(p, set) && seats(set) >= p.size && !set.some((id) => busy(p, id)) &&
      (p.zone === "" || set.join() === p.tables.join() || set.every((id) => must(tables.find((t) => t.id === id)).zone === p.zone))));
  let best: number[] | null = null;
  const placed: Record<string, string[]> = {};
  (function walk(i: number) {
    if (i === free.length) {
      const value = score(parties, tables, placed, seatFirst);
      if (!best || less(value, best)) best = value;
      return;
    }
    for (const set of options[i]) {
      if (free.slice(0, i).some((o) => clash(o, free[i]) && placed[o.ref].some((id) => set.includes(id)))) continue;
      placed[free[i].ref] = set;
      walk(i + 1);
    }
  })(0);
  return must(best);
}

interface OddDay {
  units: SuggestTable[];
  parties: SuggestParty[];
  taken: Taken[];
  firstFrom: number | undefined;
}

/** A small day of any shape: alike tables, a join of two tables, visits of one to three hours at quarter hours. */
function oddDay(next: (below: number) => number): OddDay {
  const seats = 2 + 2 * next(3);
  const units: SuggestTable[] = Array.from({ length: 2 + next(3) }, (_, i) => table(`T${i}`, next(2) === 0 ? seats : 2 + 2 * next(3), next(4) === 0 ? "bar" : "main"));
  if (next(2) === 0) units.push({ id: "j", members: [units[0].id, units[1].id], name: "J", seats: units[0].seats + units[1].seats, zone: "main" });
  const singles = units.filter((unit) => !unit.members);
  const parties = Array.from({ length: 2 + next(4) }, (_, i) => {
    const start = (18 + next(16) / 4) * HOUR;
    const named = next(2) === 0 ? [singles[next(singles.length)].id] : [];
    const zone = next(5) === 0 ? "main" : "";
    return { ref: `p${i}`, size: 1 + next(8), start, end: start + (1 + next(3)) * HOUR, zone, tables: named, fixed: named.length > 0 && next(6) === 0 };
  });
  const taken = next(3) === 0 ? [{ tableId: singles[next(singles.length)].id, start: 18 * HOUR, end: (19 + next(3)) * HOUR }] : [];
  return { units, parties, taken, firstFrom: [undefined, 3, 5][next(3)] };
}

const membersOf = (unit: SuggestTable) => unit.members ?? [unit.id];
const sameSet = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

/** What a placement of units is worth, worked out apart from the code under test. Smaller is better, first number first. */
function unitScore(day: OddDay, placed: Record<string, string[]>, seatFirst: SeatFirst): number[] {
  const free = day.parties.filter((p) => !p.fixed);
  const out = free.filter((p) => placed[p.ref].length === 0);
  const sizes = [...new Set(free.map((p) => p.size))].sort((a, b) => b - a);
  const first = day.firstFrom === undefined ? [] : [out.filter((p) => p.size >= (day.firstFrom ?? 0)).length];
  const guests = out.reduce((sum, p) => sum + p.size, 0);
  const seated = free.filter((p) => placed[p.ref].length > 0);
  const seats = (ids: string[]) => must(day.units.find((unit) => sameSet(membersOf(unit), ids))).seats;
  return [
    ...first,
    ...firstScores(seatFirst, { guests, parties: out.length, bySize: sizes.map((size) => out.filter((p) => p.size === size).length) }),
    seated.filter((p) => !sameSet(placed[p.ref], p.tables)).length,
    0,
    seated.reduce((sum, p) => sum + seats(placed[p.ref]) - p.size, 0),
  ];
}

/** The best score of every allowed placement of units, by trying them all. */
function bruteForceUnits(day: OddDay, seatFirst: SeatFirst): number[] {
  const free = day.parties.filter((p) => !p.fixed);
  const held = (p: SuggestParty, id: string) =>
    day.taken.some((t) => t.tableId === id && t.start < p.end && p.start < t.end) || day.parties.some((o) => o.fixed && clash(o, p) && o.tables.includes(id));
  const fits = (p: SuggestParty, unit: SuggestTable) => unit.seats >= p.size && !membersOf(unit).some((id) => held(p, id));
  const sent = (p: SuggestParty) => day.units.find((unit) => !unit.members && p.tables.length === 1 && unit.id === p.tables[0] && fits(p, unit));
  // A party keeps a table when its own fits and no other party of the plan was sent to it at the same time.
  const keeps = (p: SuggestParty) => sent(p) !== undefined && !free.some((o) => o !== p && clash(o, p) && o.tables.some((id) => p.tables.includes(id)));
  const options = free.map((p) => [
    ...(keeps(p) ? [] : [[] as string[]]),
    ...day.units.filter((unit) => fits(p, unit) && (unit === sent(p) || p.zone === "" || unit.zone === p.zone)).map(membersOf),
  ]);
  let best: number[] | null = null;
  const placed: Record<string, string[]> = {};
  (function walk(i: number) {
    if (i === free.length) {
      const value = unitScore(day, placed, seatFirst);
      if (!best || less(value, best)) best = value;
      return;
    }
    for (const ids of options[i]) {
      if (free.slice(0, i).some((o) => clash(o, free[i]) && placed[o.ref].some((id) => ids.includes(id)))) continue;
      placed[free[i].ref] = ids;
      walk(i + 1);
    }
  })(0);
  return must(best);
}

/** A small day with sharing: circles of parties that may sit together, pairs kept apart, neighbouring tables, and parties free to sit anywhere. */
interface SharingDay extends OddDay {
  apart: [string, string][];
  neighbours: [string, string][];
}

function sharingDay(next: (below: number) => number): SharingDay {
  const day = oddDay(next);
  // Few arrival times, so parties often arrive together; one to three guests, so they often fit together.
  const parties = day.parties.map((p) => {
    const start = (19 + next(3) / 2) * HOUR;
    const circles = [[], [0], [1], [0, 1]][next(4)];
    return { ...p, size: 1 + next(3), start, end: start + (1 + next(2)) * HOUR, circles, anywhere: p.zone !== "" && next(2) === 0 };
  });
  const refs = parties.map((p) => p.ref);
  const apart: [string, string][] = next(2) === 0 ? [[refs[0], refs[1]]] : [];
  const singles = day.units.filter((unit) => !unit.members).map((unit) => unit.id);
  const neighbours: [string, string][] = singles.slice(1).filter(() => next(2) === 0).map((id, i) => [singles[i], id]);
  return { ...day, parties, apart, neighbours };
}

const keepOf = (day: SharingDay) => ({
  apart: (a: string, b: string) => day.apart.some(([x, y]) => (x === a && y === b) || (x === b && y === a)),
  neighbours: (a: string, b: string) => day.neighbours.some(([x, y]) => (x === a && y === b) || (x === b && y === a)),
});

/** Whether a placement keeps every rule: one thing at a time per table, and shared tables only within the rules. */
function validSharing(day: SharingDay, placed: Record<string, string[]>): boolean {
  const free = day.parties.filter((p) => !p.fixed);
  const keep = keepOf(day);
  for (const [i, p] of free.entries()) {
    for (const o of free.slice(i + 1)) {
      if (!clash(p, o) || !placed[p.ref].some((id) => placed[o.ref].includes(id))) continue;
      // Only one shared table, of parties arriving together and not kept apart.
      if (!sameSet(placed[p.ref], placed[o.ref]) || p.start !== o.start || keep.apart(p.ref, o.ref)) return false;
    }
  }
  const groups = new Map<string, SuggestParty[]>();
  for (const p of free.filter((one) => placed[one.ref].length > 0)) {
    const key = `${[...placed[p.ref]].sort().join()} ${p.start}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  return [...groups.values()].every((group) => {
    if (group.length === 1) return true;
    const seats = must(day.units.find((unit) => sameSet(membersOf(unit), placed[group[0].ref]))).seats;
    // Everyone of one circle, and all their guests fit the table.
    const circle = [0, 1].some((c) => group.every((p) => p.circles?.includes(c)));
    return circle && group.reduce((sum, p) => sum + p.size, 0) <= seats;
  });
}

/** What a placement with sharing is worth, worked out apart from the code under test. Smaller is better, first number first. */
function sharingScore(day: SharingDay, placed: Record<string, string[]>, seatFirst: SeatFirst): number[] {
  const free = day.parties.filter((p) => !p.fixed);
  const base = unitScore(day, placed, seatFirst);
  const lead = base.slice(0, base.length - 3);
  const seated = free.filter((p) => placed[p.ref].length > 0);
  const seats = (ids: string[]) => must(day.units.find((unit) => sameSet(membersOf(unit), ids))).seats;
  const zoneOf = (ids: string[]) => must(day.units.find((unit) => sameSet(membersOf(unit), ids))).zone;
  const groups = new Map<string, SuggestParty[]>();
  for (const p of seated) {
    const key = `${[...placed[p.ref]].sort().join()} ${p.start}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  const keep = keepOf(day);
  const near = (a: string[], b: string[]) => a.some((x) => b.some((y) => x === y || keep.neighbours(x, y)));
  const pairs = day.parties.flatMap((p, i) => day.parties.slice(i + 1).map((o) => [p, o] as const));
  return [
    ...lead,
    seated.filter((p) => !sameSet(placed[p.ref], p.tables) && p.zone !== "" && zoneOf(placed[p.ref]) !== p.zone).length,
    [...groups.values()].reduce((sum, group) => sum + group.length - 1, 0),
    pairs.filter(([p, o]) => keep.apart(p.ref, o.ref) && clash(p, o) && near(placed[p.ref] ?? p.tables, placed[o.ref] ?? o.tables)).length,
    seated.filter((p) => !sameSet(placed[p.ref], p.tables)).length,
    0,
    [...groups.values()].reduce((sum, group) => sum + seats(placed[group[0].ref]) - group.reduce((guests, p) => guests + p.size, 0), 0),
  ];
}

/** The best score of every placement that keeps the rules, by trying them all. */
function bruteForceSharing(day: SharingDay, seatFirst: SeatFirst): number[] {
  const free = day.parties.filter((p) => !p.fixed);
  const held = (p: SuggestParty, id: string) =>
    day.taken.some((t) => t.tableId === id && t.start < p.end && p.start < t.end) || day.parties.some((o) => o.fixed && clash(o, p) && o.tables.includes(id));
  const fits = (p: SuggestParty, unit: SuggestTable) => unit.seats >= p.size && !membersOf(unit).some((id) => held(p, id));
  const sent = (p: SuggestParty) => day.units.find((unit) => !unit.members && p.tables.length === 1 && unit.id === p.tables[0] && fits(p, unit));
  const keeps = (p: SuggestParty) => sent(p) !== undefined && !free.some((o) => o !== p && clash(o, p) && o.tables.some((id) => p.tables.includes(id)));
  const options = free.map((p) => [
    ...(keeps(p) ? [] : [[] as string[]]),
    ...day.units.filter((unit) => fits(p, unit) && (unit === sent(p) || p.zone === "" || p.anywhere || unit.zone === p.zone)).map(membersOf),
  ]);
  let best: number[] | null = null;
  const placed: Record<string, string[]> = {};
  (function walk(i: number) {
    if (i === free.length) {
      if (!validSharing(day, placed)) return;
      const value = sharingScore(day, placed, seatFirst);
      if (!best || less(value, best)) best = value;
      return;
    }
    for (const ids of options[i]) {
      placed[free[i].ref] = ids;
      walk(i + 1);
    }
  })(0);
  return must(best);
}

describe("suggestTables", () => {
  it("finds the best placement there is, on small days, for each Seat first", () => {
    const next = sequence(11);
    for (let round = 0; round < 250; round++) {
      const tables = Array.from({ length: 2 + next(3) }, (_, i) => table(`T${i}`, 2 + 2 * next(3), next(3) === 0 ? "bar" : "main"));
      const parties = Array.from({ length: 2 + next(4) }, (_, i) => {
        const named = next(2) === 0 ? [tables[next(tables.length)].id] : [];
        return party(`p${i}`, 1 + next(8), 19 + next(4), named, { zone: next(5) === 0 ? "main" : "", fixed: named.length > 0 && next(5) === 0 });
      });
      const taken = next(3) === 0 ? [{ tableId: tables[0].id, start: 18 * HOUR, end: 20 * HOUR }] : [];
      for (const seatFirst of SEAT_FIRST) {
        const found = suggestTables(parties, tables, taken, seatFirst);
        const label = JSON.stringify({ round, seatFirst, tables, parties, taken });
        expect(score(parties, tables, Object.fromEntries(found.tables), seatFirst), label).toEqual(bruteForce(parties, tables, taken, seatFirst));
      }
    }
  });

  it("finds the best placement there is with joins, odd hours, holds and a first size, for each Seat first", () => {
    const next = sequence(29);
    for (let round = 0; round < 300; round++) {
      const day = oddDay(next);
      for (const seatFirst of SEAT_FIRST) {
        const found = Object.fromEntries(suggestTables(day.parties, day.units, day.taken, seatFirst, day.firstFrom).tables);
        const label = JSON.stringify({ round, seatFirst, ...day });
        expect(unitScore(day, found, seatFirst), label).toEqual(bruteForceUnits(day, seatFirst));
      }
    }
  });

  it("finds the best placement there is with shared tables, parties kept apart and areas, for each Seat first", () => {
    const next = sequence(47);
    for (let round = 0; round < 200; round++) {
      const day = sharingDay(next);
      for (const seatFirst of SEAT_FIRST) {
        const found = Object.fromEntries(suggestTables(day.parties, day.units, day.taken, seatFirst, day.firstFrom, keepOf(day)).tables);
        const label = JSON.stringify({ round, seatFirst, ...day });
        expect(validSharing(day, found), label).toBe(true);
        expect(sharingScore(day, found, seatFirst), label).toEqual(bruteForceSharing(day, seatFirst));
      }
    }
  });

  it("says which parties share a table, and shares none without circles", () => {
    const tables = [table("T1", 4)];
    const parties = ["a", "b", "c"].map((ref) => party(ref, 1, 20, [], { circles: [0] }));
    const shared = suggestTables(parties, tables, []);
    expect([...shared.shared].sort()).toEqual(["a", "b", "c"]);
    expect(Object.values(Object.fromEntries(shared.tables))).toEqual([["t1"], ["t1"], ["t1"]]);
    const alone = suggestTables(parties.map(({ circles: _, ...p }) => p), tables, []);
    expect(alone.shared.size).toBe(0);
    expect(Object.values(Object.fromEntries(alone.tables)).filter((ids) => ids.length)).toHaveLength(1);
  });

  it("seats the biggest group first by default, and lets the person choose otherwise", () => {
    // One table for six: the group of six, or the two fours before and after it.
    const tables = [table("T1", 6)];
    const parties = [party("six", 6, 20), party("four-a", 4, 19), party("four-b", 4, 21)];
    expect(answer(parties, tables, [])).toEqual({ six: ["t1"], "four-a": [], "four-b": [] });
    expect(answer(parties, tables, [], "most_guests")).toEqual({ six: [], "four-a": ["t1"], "four-b": ["t1"] });
    expect(answer(parties, tables, [], "most_parties")).toEqual({ six: [], "four-a": ["t1"], "four-b": ["t1"] });
  });

  it("never joins tables, however big the group", () => {
    const tables = [table("T1", 4), table("T2", 4)];
    expect(answer([party("eight", 8, 20)], tables, [])).toEqual({ eight: [] });
  });

  it("makes room for a bigger group by moving a smaller one, which still has a table", () => {
    const tables = [table("T1", 6), table("T2", 2)];
    expect(answer([party("lee", 2, 20, ["t1"]), party("ruiz", 6, 20)], tables, [])).toEqual({ lee: ["t2"], ruiz: ["t1"] });
  });

  it("never takes a table away from a party that has one, even for a bigger group", () => {
    expect(answer([party("lee", 2, 20, ["t1"]), party("ruiz", 6, 20)], [table("T1", 6)], [])).toEqual({ lee: ["t1"], ruiz: [] });
  });

  it("never moves a seated or pinned party", () => {
    const tables = [table("T1", 6), table("T2", 2)];
    expect(answer([party("lee", 2, 20, ["t1"], { fixed: true }), party("ruiz", 6, 20)], tables, [])).toEqual({ lee: ["t1"], ruiz: [] });
  });

  it("changes nothing on a day that is already fine, even where fewer seats could be empty", () => {
    const tables = [table("T1", 8), table("T2", 2)];
    expect(answer([party("lee", 2, 20, ["t1"])], tables, [])).toEqual({ lee: ["t1"] });
  });

  /** A full house of 60 tables with 300 parties, some of them new. */
  function bigDay(seed: number) {
    const next = sequence(seed);
    const tables = Array.from({ length: 60 }, (_, i) => table(`T${i + 1}`, [2, 2, 4, 4, 6, 8][i % 6]));
    const parties: SuggestParty[] = [];
    for (let turn = 0; turn < 5; turn++) {
      for (const [i, t] of tables.entries()) {
        const isNew = next(6) === 0;
        parties.push(party(`p${turn}-${i}`, Math.max(1, t.seats - next(3)), 12 + turn * 2 + (next(4) === 0 ? 0.25 : 0), isNew ? [] : [t.id], { end: (14 + turn * 2) * HOUR }));
      }
    }
    return { tables, parties };
  }

  it("gives the same answer again, and whatever the order of the request", () => {
    const { tables, parties } = bigDay(3);
    const first = suggestTables(parties, tables, []);
    const again = suggestTables([...parties].reverse(), [...tables].reverse(), []);
    expect(Object.fromEntries(again.tables)).toEqual(Object.fromEntries(first.tables));
  });

  it.each([3, 4, 5])("answers a day of 60 tables and 300 parties in under a second, without a clash (%i)", (seed) => {
    const { tables, parties } = bigDay(seed);
    parties.push(...Array.from({ length: 12 }, (_, i) => party(`extra-${i}`, 5 + (i % 8), 20)));
    const started = performance.now();
    const found = suggestTables(parties, tables, []);
    const took = performance.now() - started;
    for (const a of parties) {
      for (const b of parties) {
        if (a === b || !clash(a, b)) continue;
        expect(must(found.tables.get(a.ref)).filter((id) => must(found.tables.get(b.ref)).includes(id))).toEqual([]);
      }
      if (a.tables.length) expect(must(found.tables.get(a.ref)).length).toBeGreaterThan(0);
    }
    expect(took).toBeLessThan(1000);
  });
});
