import loadHighs from "highs";

/** A cost compared number by number: the first number decides, the next breaks a tie, and so on. */
export type Cost = number[];

/** One way to seat a party: the tables it takes (the members of one unit, or its tables as sent), and its cost. */
export interface Choice {
  tables: string[];
  cost: Cost;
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

// HiGHS compiled to WebAssembly: loaded once when this module is first imported, then reused by every solve.
const highs = await loadHighs();

/**
 * The best choice for every party, as one integer program solved exactly by HiGHS (ADR-0036).
 *
 * A 0/1 variable says that party p takes choice c. Each party takes at most one choice, exactly one when it may not
 * wait. Each table holds one party at a time: for each table and each instant a party using it arrives, the parties
 * there then may take at most one choice with that table. Visits are intervals, so the parties there at some instant
 * are all there at one of their arrivals: these rows cover every clash.
 *
 * The goals are solved in their order: minimise the first number of the cost, fix it at its optimum, then the next.
 * Goals with few values are merged into one run with weights that keep their order exactly (see `blocksOf`). HiGHS answers "Optimal" only when it has proven the optimum (with no relative gap allowed, and the
 * costs whole numbers, the absolute gap it allows is below one). Anything else is an error, never an answer.
 * Returns the index of the choice of each party, or -1 for none.
 */
export function solveSeating(parties: Seatable[], width: number): number[] {
  const out = parties.map(() => -1);
  // Parties that never want one table at the same time are independent: each part is solved on its own, and the
  // best of each part together is the best of the whole, as the goals add up part by part.
  for (const part of partsOf(parties)) {
    const answer = solvePart(part.map((p) => parties[p]), width);
    for (const [k, p] of part.entries()) out[p] = answer[k];
  }
  return out;
}

function solvePart(parties: Seatable[], width: number): number[] {
  const columns = parties.flatMap((party, p) => party.choices.map((_, c) => ({ p, c })));
  if (columns.length === 0) return parties.map(() => -1);
  const goals = Array.from({ length: width }, (_, level) => columns.map(({ p, c }) => parties[p].choices[c].cost[level] - (parties[p].waiting?.[level] ?? 0)));
  const blocks = blocksOf(parties, columns, goals.filter((costs) => costs.some((value) => value !== 0)));
  const model = highs.createModel();
  try {
    // Costs are whole numbers, so a placement within less than one of the proven bound is the optimum. This build
    // runs on one thread; with a fixed seed the same day always gets the same answer.
    model.options.set({ output_flag: false, mip_rel_gap: 0, mip_abs_gap: 0.999, random_seed: 0 });
    model.passModel(modelData(columns.length, [...partyRows(parties, columns), ...tableRows(parties, columns)]));
    // With no goal at all, one run with no cost finds a placement.
    let values: Float64Array = blocks.length ? new Float64Array(columns.length) : runLevel(model, columns.map(() => 0), null);
    for (const [k, block] of blocks.entries()) {
      // When the placement already found reaches the least each party could add on its own, it is optimal for this
      // goal too, without a run.
      if (k === 0 || dot(block.costs, values) !== floorOf(parties, columns, block.costs)) values = runLevel(model, block.costs, k === 0 ? null : values);
      // Each goal of the block fixed at its optimum, a whole number, for the goals after it. One row per goal keeps
      // the rows small numbers; a row of the weighted sum would make the later runs much harder.
      for (const costs of block.goals) {
        const used = costs.flatMap((value, j) => (value === 0 ? [] : [j]));
        model.addRow(-highs.infinity, dot(costs, values) + 0.5, { indices: used, values: used.map((j) => costs[j]) });
      }
    }
    return chosen(parties, columns, values);
  } finally {
    model.dispose();
  }
}

/**
 * Up to this many values, a weighted sum of goals stays a whole number far inside what a double holds exactly and
 * what the solver's tolerances (about 1e-6) can tell apart, so merged goals are solved as exactly as single ones.
 */
const EXACT_SPAN = 2 ** 31;

/**
 * Goals merged into fewer runs, when that changes no answer. A goal's span is how far apart two placements can be on
 * it: the sum over the parties of their dearest less their cheapest choice (waiting counts as a choice of cost 0).
 * Merged as `sum of W_k * goal_k`, with the last weight 1 and each weight the one after it times (that goal's span + 1),
 * the weights after goal k add up, times their spans, to W_k - 1 at most: a placement better on goal k by one or more
 * is always better on the sum, so the sum orders placements exactly as the goals one after the other do.
 */
function blocksOf(parties: Seatable[], columns: { p: number }[], goals: number[][]): { goals: number[][]; costs: number[] }[] {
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

function merge(block: number[][], parties: Seatable[], columns: { p: number }[]): number[] {
  const out = block[0].map(() => 0);
  let weight = 1;
  for (const costs of [...block].reverse()) {
    for (const [j, value] of costs.entries()) out[j] += weight * value;
    weight *= spanOf(parties, columns, costs) + 1;
  }
  return out;
}

function spanOf(parties: Seatable[], columns: { p: number }[], costs: number[]): number {
  const high = parties.map((party) => (party.waiting ? 0 : Number.NEGATIVE_INFINITY));
  const low = parties.map((party) => (party.waiting ? 0 : Number.POSITIVE_INFINITY));
  for (const [j, { p }] of columns.entries()) {
    high[p] = Math.max(high[p], costs[j]);
    low[p] = Math.min(low[p], costs[j]);
  }
  return parties.reduce((sum, _, p) => sum + (Number.isFinite(high[p]) ? high[p] - low[p] : 0), 0);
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

/** The least a goal can be: each party at its cheapest choice, or at none when it may wait and that is cheaper. */
function floorOf(parties: Seatable[], columns: { p: number }[], costs: number[]): number {
  const least = parties.map((party) => (party.waiting ? 0 : Number.POSITIVE_INFINITY));
  for (const [j, { p }] of columns.entries()) least[p] = Math.min(least[p], costs[j]);
  return least.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
}

/** For each table, the parties that may take it. */
function usersOf(parties: Seatable[]): number[][] {
  const byTable = new Map<string, number[]>();
  for (const [p, party] of parties.entries()) {
    for (const id of new Set(party.choices.flatMap((choice) => choice.tables))) byTable.set(id, [...(byTable.get(id) ?? []), p]);
  }
  return [...byTable.values()];
}

/** The independent parts: parties linked when they may want one table at the same time. */
function partsOf(parties: Seatable[]): number[][] {
  const root = parties.map((_, p) => p);
  const find = (p: number): number => (root[p] === p ? p : find(root[p]));
  const meet = (p: number, q: number) => parties[p].start < parties[q].end && parties[q].start < parties[p].end;
  for (const using of usersOf(parties)) {
    for (const [k, p] of using.entries()) {
      for (const q of using.slice(k + 1).filter((other) => meet(p, other))) root[find(p)] = find(q);
    }
  }
  const parts = new Map<number, number[]>();
  for (const p of parties.keys()) parts.set(find(p), [...(parts.get(find(p)) ?? []), p]);
  return [...parts.values()];
}

interface Row {
  upper: number;
  lower: number;
  columns: number[];
}

/** Each party takes at most one choice, or exactly one when it may not wait. */
function partyRows(parties: Seatable[], columns: { p: number }[]): Row[] {
  return parties.map((party, p) => ({
    lower: party.waiting ? 0 : 1,
    upper: 1,
    columns: columns.flatMap((column, j) => (column.p === p ? [j] : [])),
  }));
}

/** One party at a time at each table: a row per table and per arrival of a party that may use it. */
function tableRows(parties: Seatable[], columns: { p: number; c: number }[]): Row[] {
  const byTable = new Map<string, number[]>();
  for (const [j, { p, c }] of columns.entries()) {
    for (const id of parties[p].choices[c].tables) byTable.set(id, [...(byTable.get(id) ?? []), j]);
  }
  const seen = new Set<string>();
  const rows: Row[] = [];
  for (const using of byTable.values()) {
    for (const at of new Set(using.map((j) => parties[columns[j].p].start))) {
      const there = using.filter((j) => parties[columns[j].p].start <= at && at < parties[columns[j].p].end);
      const key = there.join();
      // A row with one party only says what its own row says.
      if (new Set(there.map((j) => columns[j].p)).size < 2 || seen.has(key)) continue;
      seen.add(key);
      rows.push({ lower: 0, upper: 1, columns: there });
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
    matrix: { format: "csr" as const, numRows: rows.length, numCols, starts, indices: rows.flatMap((row) => row.columns), values: rows.flatMap((row) => row.columns.map(() => 1)) },
    integrality: new Array(numCols).fill(highs.constants.variableType.integer),
  };
}

function chosen(parties: Seatable[], columns: { p: number; c: number }[], values: ArrayLike<number>): number[] {
  const out = parties.map(() => -1);
  for (const [j, { p, c }] of columns.entries()) if (values[j] > 0.5) out[p] = c;
  return out;
}
