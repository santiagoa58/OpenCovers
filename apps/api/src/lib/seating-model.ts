import loadHighs from "highs";

/** A cost compared number by number: the first number decides, the next breaks a tie, and so on. */
export type Cost = number[];

/** A table a party may share with others of one circle that arrive with it (ADR-0035). */
export interface Shared {
  /** The circle: parties that may sit together. A party in several circles has a choice for each. */
  circle: number;
  /** The seats of the table (or tables) the choice takes. */
  seats: number;
  /** What the table costs once, however many of the circle sit at it. Every choice of one table and circle gives the same. */
  open: Cost;
}

/** One way to seat a party: the tables it takes (the members of one unit, or its tables as sent), and its cost. */
export interface Choice {
  tables: string[];
  cost: Cost;
  /** Present when others of its circle that arrive with the party may sit at these tables too; else a table of its own. */
  shared?: Shared;
}

/** A party free to move, as the model sees it. */
export interface Seatable {
  start: number;
  end: number;
  size: number;
  choices: Choice[];
  /** What it costs without a table; null when it must have one of its choices (it had a valid table of its own). */
  waiting: Cost | null;
}

/** Parties the person keeps apart (ADR-0035): never at one table, and preferably not at neighbouring ones. */
export interface Apart {
  /** Pairs of indexes into the parties. */
  pairs: [number, number][];
  /** Whether two sets of tables are the same or stand next to each other. */
  near(a: string[], b: string[]): boolean;
  /** What a pair at neighbouring tables at the same time costs. */
  cost: Cost;
}

// HiGHS compiled to WebAssembly: loaded once when this module is first imported, then reused by every solve.
const highs = await loadHighs();

/**
 * The best choice for every party, as one integer program solved exactly by HiGHS (ADR-0036).
 *
 * A 0/1 variable says that party p takes choice c. Each party takes at most one choice, exactly one when it may not
 * wait. A table holds one thing at a time: a party with a table of its own, or one shared table, the guests of one
 * circle who arrive together (see `groupRows`); without circles, every party has a table of its own, as it always had.
 * Parties kept apart never share and preferably do not sit side by side (see `apartRows`). For each table and each instant something using it
 * arrives, the things there then may be at most one. Visits are intervals, so things there at some instant are all
 * there at one of their arrivals: these rows cover every clash.
 *
 * The goals are solved in their order: minimise the first number of the cost, fix it at its optimum, then the next.
 * Goals with few values are merged into one run with weights that keep their order exactly (see `blocksOf`). HiGHS
 * answers "Optimal" only when it has proven the optimum (with no relative gap allowed, and the costs whole numbers, the
 * absolute gap it allows is below one). Anything else is an error, never an answer.
 * Returns the index of the choice of each party, or -1 for none.
 */
export function solveSeating(parties: Seatable[], width: number, apart?: Apart): number[] {
  const out = parties.map(() => -1);
  // Parties that never want one table at the same time, and are not kept apart, are independent: each part is solved
  // on its own, and the best of each part together is the best of the whole, as the goals add up part by part.
  for (const part of partsOf(parties, apart?.pairs ?? [])) {
    const index = new Map(part.map((p, k) => [p, k]));
    const pairs = (apart?.pairs ?? []).flatMap(([p, q]) => (index.has(p) && index.has(q) ? [[index.get(p) ?? 0, index.get(q) ?? 0] as [number, number]] : []));
    const answer = solvePart(part.map((p) => parties[p]), width, apart && { ...apart, pairs });
    for (const [k, p] of part.entries()) out[p] = answer[k];
  }
  return out;
}

/**
 * A variable of the model: a choice of a party; a shared table, held by a circle from `start` to `end`; or a pair kept
 * apart sitting at neighbouring tables. `party` is -1 for the last two.
 */
interface Column {
  party: number;
  choice: number;
  cost: Cost;
}

/** Something that holds tables for a while: a choice of a table of one's own, or a shared table. */
interface Holder {
  column: number;
  /** Who holds it: two choices of one party never clash, as the party takes one. */
  owner: string;
  tables: string[];
  start: number;
  end: number;
}

interface Row {
  lower: number;
  upper: number;
  columns: number[];
  values: number[];
}

/** The variables, the rows, and what each variable costs at each goal. */
interface Model {
  columns: Column[];
  rows: Row[];
}

function solvePart(parties: Seatable[], width: number, apart: Apart | undefined): number[] {
  const model = modelOf(parties, apart);
  const { columns } = model;
  if (columns.length === 0) return parties.map(() => -1);
  const goals = Array.from({ length: width }, (_, level) => columns.map((column) => column.cost[level]));
  const blocks = blocksOf(parties, columns, goals.filter((costs) => costs.some((value) => value !== 0)));
  const solver = highs.createModel();
  try {
    // Costs are whole numbers, so a placement within less than one of the proven bound is the optimum. This build
    // runs on one thread; with a fixed seed the same day always gets the same answer.
    solver.options.set({ output_flag: false, mip_rel_gap: 0, mip_abs_gap: 0.999, random_seed: 0 });
    solver.passModel(modelData(columns.length, model.rows));
    // With no goal at all, one run with no cost finds a placement.
    let values: Float64Array = blocks.length ? new Float64Array(columns.length) : runLevel(solver, columns.map(() => 0), null);
    for (const [k, block] of blocks.entries()) {
      // When the placement already found reaches the least each party could add on its own, it is optimal for this
      // goal too, without a run.
      if (k === 0 || dot(block.costs, values) !== floorOf(parties, columns, block.costs)) values = runLevel(solver, block.costs, k === 0 ? null : values);
      // Each goal of the block fixed at its optimum, a whole number, for the goals after it. One row per goal keeps
      // the rows small numbers; a row of the weighted sum would make the later runs much harder.
      for (const costs of block.goals) {
        const used = costs.flatMap((value, j) => (value === 0 ? [] : [j]));
        solver.addRow(-highs.infinity, dot(costs, values) + 0.5, { indices: used, values: used.map((j) => costs[j]) });
      }
    }
    return chosen(parties, columns, values);
  } finally {
    solver.dispose();
  }
}

/** The variables and rows of one part. */
function modelOf(parties: Seatable[], apart: Apart | undefined): Model {
  const columns: Column[] = [];
  const holders: Holder[] = [];
  for (const [p, party] of parties.entries()) {
    for (const [c, choice] of party.choices.entries()) {
      // What a choice costs is counted against waiting, which is what the party costs without one.
      columns.push({ party: p, choice: c, cost: choice.cost.map((value, level) => value - (party.waiting?.[level] ?? 0)) });
      if (!choice.shared) holders.push({ column: columns.length - 1, owner: `${p}`, tables: choice.tables, start: party.start, end: party.end });
    }
  }
  const rows = [...partyRows(parties, columns), ...groupRows(parties, columns, holders)];
  if (apart) rows.push(...apartRows(parties, columns, apart));
  rows.push(...tableRows(holders));
  return { columns, rows };
}

/**
 * Up to this many values, a weighted sum of goals stays a whole number far inside what a double holds exactly and
 * what the solver's tolerances (about 1e-6) can tell apart, so merged goals are solved as exactly as single ones.
 */
const EXACT_SPAN = 2 ** 31;

/**
 * Goals merged into fewer runs, when that changes no answer. A goal's span is how far apart two placements can be on
 * it: the sum over the parties of their dearest less their cheapest choice (waiting counts as a choice of cost 0), and
 * over the other variables of how far their cost is from 0. Merged as `sum of W_k * goal_k`, with the last weight 1 and
 * each weight the one after it times (that goal's span + 1), the weights after goal k add up, times their spans, to
 * W_k - 1 at most: a placement better on goal k by one or more is always better on the sum, so the sum orders
 * placements exactly as the goals one after the other do.
 */
function blocksOf(parties: Seatable[], columns: Column[], goals: number[][]): { goals: number[][]; costs: number[] }[] {
  const blocks: { goals: number[][]; costs: number[] }[] = [];
  let block: number[][] = [];
  let product = 1;
  for (const costs of goals) {
    const span = spanOf(parties, columns, costs) + 1;
    if (block.length > 0 && product * span > EXACT_SPAN) {
      blocks.push({ goals: block, costs: merge(block, parties, columns) });
      block = [];
      product = 1;
    }
    block.push(costs);
    product *= span;
  }
  if (block.length > 0) blocks.push({ goals: block, costs: merge(block, parties, columns) });
  return blocks;
}

function merge(block: number[][], parties: Seatable[], columns: Column[]): number[] {
  const out = block[0].map(() => 0);
  let weight = 1;
  for (const costs of [...block].reverse()) {
    for (const [j, value] of costs.entries()) out[j] += weight * value;
    weight *= spanOf(parties, columns, costs) + 1;
  }
  return out;
}

/** The least and the most each party adds to a goal, and what the other variables add at the least and the most. */
function rangeOf(parties: Seatable[], columns: Column[], costs: number[]) {
  const high = parties.map((party) => (party.waiting ? 0 : Number.NEGATIVE_INFINITY));
  const low = parties.map((party) => (party.waiting ? 0 : Number.POSITIVE_INFINITY));
  let otherLow = 0;
  let otherHigh = 0;
  for (const [j, { party: p }] of columns.entries()) {
    if (p < 0) {
      otherLow += Math.min(0, costs[j]);
      otherHigh += Math.max(0, costs[j]);
      continue;
    }
    high[p] = Math.max(high[p], costs[j]);
    low[p] = Math.min(low[p], costs[j]);
  }
  return { high, low, otherLow, otherHigh };
}

function spanOf(parties: Seatable[], columns: Column[], costs: number[]): number {
  const { high, low, otherLow, otherHigh } = rangeOf(parties, columns, costs);
  return parties.reduce((sum, _, p) => sum + (Number.isFinite(high[p]) ? high[p] - low[p] : 0), otherHigh - otherLow);
}

/** The least a goal can be: each party at its cheapest choice, or at none when it may wait, each other variable at its cheapest. */
function floorOf(parties: Seatable[], columns: Column[], costs: number[]): number {
  const { low, otherLow } = rangeOf(parties, columns, costs);
  return low.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), otherLow);
}

/** Solves for one goal, from the placement found for the goal before; only a proven optimum is an answer. */
function runLevel(model: ReturnType<typeof highs.createModel>, costs: number[], start: Float64Array | null): Float64Array {
  model.changeColsCost({ kind: "range", from: 0, to: costs.length - 1 }, costs);
  // The optimum of the goal before still meets every row: a good start, not a proof.
  if (start) model.setSolution({ colValue: start });
  model.run();
  if (model.getModelStatus() !== highs.constants.modelStatus.optimal) throw new Error(`seating: the solver did not prove an optimum (status ${model.getModelStatus()})`);
  return model.getSolution().colValue;
}

/** The value of a placement for one goal, as a whole number. */
const dot = (costs: number[], values: ArrayLike<number>) => costs.reduce((sum, value, j) => sum + (values[j] > 0.5 ? value : 0), 0);

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;

/** For each table, the parties that may take it. */
function usersOf(parties: Seatable[]): number[][] {
  const byTable = new Map<string, number[]>();
  for (const [p, party] of parties.entries()) {
    for (const id of new Set(party.choices.flatMap((choice) => choice.tables))) byTable.set(id, [...(byTable.get(id) ?? []), p]);
  }
  return [...byTable.values()];
}

/**
 * The independent parts: parties linked when they may want one table at the same time, or are kept apart then. At one
 * table, visits sorted by arrival that overlap the ones before them (reach past their arrival) are one part with them:
 * the same parts as linking every overlapping pair, without going through every pair.
 */
function partsOf(parties: Seatable[], pairs: [number, number][]): number[][] {
  const root = parties.map((_, p) => p);
  const find = (p: number): number => {
    let top = p;
    while (root[top] !== top) top = root[top];
    root[p] = top;
    return top;
  };
  const link = (p: number, q: number) => {
    root[find(p)] = find(q);
  };
  for (const using of usersOf(parties)) {
    const sorted = [...using].sort((p, q) => parties[p].start - parties[q].start);
    let reach = Number.NEGATIVE_INFINITY;
    for (const [k, p] of sorted.entries()) {
      if (k > 0 && parties[p].start < reach) link(p, sorted[k - 1]);
      reach = Math.max(reach, parties[p].end);
    }
  }
  for (const [p, q] of pairs) if (overlaps(parties[p], parties[q])) link(p, q);
  const parts = new Map<number, number[]>();
  for (const p of parties.keys()) parts.set(find(p), [...(parts.get(find(p)) ?? []), p]);
  return [...parts.values()];
}

/** Each party takes at most one choice, or exactly one when it may not wait. */
function partyRows(parties: Seatable[], columns: Column[]): Row[] {
  return parties.map((party, p) => {
    const own = columns.flatMap((column, j) => (column.party === p ? [j] : []));
    return { lower: party.waiting ? 0 : 1, upper: 1, columns: own, values: own.map(() => 1) };
  });
}

/**
 * The tables a circle shares (ADR-0035). For each set of tables, arrival time and circle, one 0/1 variable per time a
 * guest there could leave (the end of a visit): "this table is shared from the arrival until then". The table rows see
 * that variable as one thing holding the tables, like a party with a table of its own. Rows, for each such time `e`:
 * - the guests who stay until `e` or later fit the table, and need it held until `e` or later: the sum of their sizes
 *   is at most the seats times the variables of `e` and later. Only one variable can be 1 (all of them hold the tables
 *   at the arrival), so at the earliest `e` this says all the guests fit together, as joining them into one party needs,
 *   and a guest who stays until `e` keeps the table held at least that long.
 * - the table is held until `e` only if a guest leaves at `e`: never longer than its guests, and never empty.
 * So a shared table is held from the arrival to the last guest's leaving, exactly when someone of the circle sits there.
 */
function groupRows(parties: Seatable[], columns: Column[], holders: Holder[]): Row[] {
  const groups = new Map<string, { tables: string[]; start: number; seats: number; open: Cost; members: number[] }>();
  for (const [j, { party: p, choice: c }] of columns.entries()) {
    const { shared } = parties[p].choices[c];
    if (!shared) continue;
    const { tables } = parties[p].choices[c];
    // TODO(seating): the group key holds the exact start, so parties are joined only when they arrive at the same minute.
    // Two parties of one circle arriving at 19:00 and 19:15 never share a table and one is left out although the table
    // is free. Allow different arrivals (needs a per-member time, see joined.ts).
    const key = JSON.stringify([tables, parties[p].start, shared.circle]);
    const group = groups.get(key) ?? { tables, start: parties[p].start, seats: shared.seats, open: shared.open, members: [] };
    group.members.push(j);
    groups.set(key, group);
  }
  const rows: Row[] = [];
  for (const [key, group] of groups) {
    const endOf = (j: number) => parties[columns[j].party].end;
    const ends = [...new Set(group.members.map(endOf))].sort((a, b) => a - b);
    const held = ends.map((end) => {
      columns.push({ party: -1, choice: -1, cost: group.open });
      holders.push({ column: columns.length - 1, owner: `${key} ${end}`, tables: group.tables, start: group.start, end });
      return { end, column: columns.length - 1 };
    });
    for (const at of ends) {
      const there = group.members.filter((j) => endOf(j) >= at);
      const long = held.filter((one) => one.end >= at).map((one) => one.column);
      rows.push({ lower: -highs.infinity, upper: 0, columns: [...there, ...long], values: [...there.map((j) => parties[columns[j].party].size), ...long.map(() => -group.seats)] });
    }
    for (const one of held) {
      const leaving = group.members.filter((j) => endOf(j) === one.end);
      rows.push({ lower: -highs.infinity, upper: 0, columns: [one.column, ...leaving], values: [1, ...leaving.map(() => -1)] });
    }
  }
  return rows;
}

/**
 * Two parties kept apart: never at one shared table (one row per shared choice of the first: it, or any choice of the
 * second at the same tables, at most one), and a variable that costs `apart.cost` when they sit at neighbouring tables
 * at the same time: for each choice of the first, it plus the second's choices near it, less the variable, at most 1,
 * so the variable is 1 whenever both are taken.
 */
function apartRows(parties: Seatable[], columns: Column[], apart: Apart): Row[] {
  const rows: Row[] = [];
  const of = (p: number) => columns.flatMap((column, j) => (column.party === p ? [j] : []));
  const tablesOf = (j: number) => parties[columns[j].party].choices[columns[j].choice];
  for (const [p, q] of apart.pairs) {
    if (!overlaps(parties[p], parties[q])) continue;
    for (const j of of(p).filter((one) => tablesOf(one).shared)) {
      const same = of(q).filter((k) => tablesOf(k).shared && tablesOf(k).tables.join() === tablesOf(j).tables.join());
      if (same.length) rows.push({ lower: -highs.infinity, upper: 1, columns: [j, ...same], values: [j, ...same].map(() => 1) });
    }
    const nearRows = of(p).flatMap((j) => {
      const close = of(q).filter((k) => apart.near(tablesOf(j).tables, tablesOf(k).tables));
      return close.length ? [{ lower: -highs.infinity, upper: 1, columns: [j, ...close], values: [j, ...close].map(() => 1) }] : [];
    });
    if (nearRows.length === 0) continue;
    columns.push({ party: -1, choice: -1, cost: apart.cost });
    for (const row of nearRows) rows.push({ lower: -highs.infinity, upper: 1, columns: [...row.columns, columns.length - 1], values: [...row.values, -1] });
  }
  return rows;
}

/** One thing at a time at each table: a row per table and per arrival of something that may hold it. */
function tableRows(holders: Holder[]): Row[] {
  const byTable = new Map<string, Holder[]>();
  for (const holder of holders) for (const id of holder.tables) byTable.set(id, [...(byTable.get(id) ?? []), holder]);
  const seen = new Set<string>();
  const rows: Row[] = [];
  for (const using of byTable.values()) {
    for (const at of new Set(using.map((holder) => holder.start))) {
      const there = using.filter((holder) => holder.start <= at && at < holder.end);
      const key = there.map((holder) => holder.column).join();
      // A row with one owner only says what its own row says.
      if (new Set(there.map((holder) => holder.owner)).size < 2 || seen.has(key)) continue;
      seen.add(key);
      rows.push({ lower: -highs.infinity, upper: 1, columns: there.map((holder) => holder.column), values: there.map(() => 1) });
    }
  }
  return rows;
}

/** The rows in compressed form, every variable 0 or 1 and whole. */
function modelData(numCols: number, rows: Row[]) {
  const starts = [0];
  for (const row of rows) starts.push(starts[starts.length - 1] + row.columns.length);
  return {
    numCols,
    numRows: rows.length,
    colCost: new Array<number>(numCols).fill(0),
    colLower: new Array<number>(numCols).fill(0),
    colUpper: new Array<number>(numCols).fill(1),
    rowLower: rows.map((row) => row.lower),
    rowUpper: rows.map((row) => row.upper),
    matrix: { format: "csr" as const, numRows: rows.length, numCols, starts, indices: rows.flatMap((row) => row.columns), values: rows.flatMap((row) => row.values) },
    integrality: new Array(numCols).fill(highs.constants.variableType.integer),
  };
}

function chosen(parties: Seatable[], columns: Column[], values: ArrayLike<number>): number[] {
  const out = parties.map(() => -1);
  for (const [j, { party, choice }] of columns.entries()) if (party >= 0 && values[j] > 0.5) out[party] = choice;
  return out;
}
