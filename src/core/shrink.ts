import { acceptsArguments } from "./generate.ts";
import { changeKey } from "./change.ts";
import { snapshotKey } from "./snapshot.ts";
import type { Comparison, Finding, Input, Parameter, Trial } from "./types.ts";

export interface ShrinkOptions {
  /** Maximum distinct candidate evaluations for one reduction. */
  maxEvaluations?: number;
}

export type Evaluate = (args: Input[]) => Promise<Comparison>;
type Interval = { from: number; to: number; withNumber: (n: number) => Input[] };
type Candidate = Input[] | Interval;

const simpleNumbers = [0, -0, ...[1, 2, 3, 4, 5, 0.5, 0.1, 0.2, 0.3, 0.4, 0.25, 0.01]
  .flatMap((number) => [number, -number])];

function* numberReductions(value: number, replace: (value: Input) => Input[]): Iterable<Candidate> {
  const rank = simpleNumbers.findIndex((number) => Object.is(number, value));
  if (rank >= 0) {
    for (const number of simpleNumbers.slice(0, rank)) yield replace(number);
    return;
  }
  for (const number of simpleNumbers) yield replace(number);

  const limit = Number.MAX_SAFE_INTEGER;
  if (!Number.isFinite(value)) {
    for (const number of [limit, -limit, Number.MAX_VALUE, -Number.MAX_VALUE]) yield replace(number);
    return;
  }
  const integer = Number.isInteger(value);
  const truncated = Math.trunc(value);
  const sign = Math.sign(value);
  if (!integer && truncated !== 0) {
    yield replace(truncated);
    yield replace(truncated + sign);
  }
  if (Math.abs(value) > limit) yield replace(sign * limit);
  if (!integer) {
    const decimalPlaces = [1, 2, 3];
    const precision = decimalPlaces.find((places) => Number(value.toFixed(places)) === value) ?? Infinity;
    for (const places of decimalPlaces) {
      if (places > precision) break;
      const round = (number: number) => Number(number.toFixed(places));
      const rounded = round(value);
      const step = sign * 10 ** -places;
      for (const number of [rounded, round(rounded - step), round(rounded + step)]) {
        if (places < precision || Math.abs(number) < Math.abs(value)) yield replace(number);
      }
    }
    if (Number.isFinite(precision)) return;
  }
  yield { from: integer ? 0 : truncated, to: value, withNumber: replace };
}

function* cuts(length: number): Iterable<[number, number]> {
  for (let size = length; size > 0; size = Math.floor(size / 2)) {
    for (let index = 0; index + size <= length; index++) yield [index, index + size];
  }
}

function* reductions(value: Input, replace: (value: Input) => Input[]): Iterable<Candidate> {
  if (value === undefined || value === null) return;
  yield replace(undefined);
  yield replace(null);
  if (typeof value === "number") {
    yield* numberReductions(value, replace);
  } else if (typeof value === "string") {
    for (const [start, end] of cuts(value.length)) yield replace(value.slice(0, start) + value.slice(end));
    for (let index = 0; index < value.length; index++) {
      for (const replacement of [" ", "0", "A", "a"]) {
        if (replacement < value[index]!) yield replace(value.slice(0, index) + replacement + value.slice(index + 1));
      }
    }
  } else if (value === true) {
    yield replace(false);
  } else if (Array.isArray(value)) {
    for (const [start, end] of cuts(value.length)) yield replace([...value.slice(0, start), ...value.slice(end)]);
    for (const [index, item] of value.entries()) {
      yield* reductions(item, (candidate) => replace(value.with(index, candidate)));
    }
  } else if (typeof value === "object") {
    const entries = Object.entries(value);
    for (const [start, end] of cuts(entries.length)) {
      yield replace(Object.fromEntries([...entries.slice(0, start), ...entries.slice(end)]));
    }
    for (const [index, [key, item]] of entries.entries()) {
      yield* reductions(item, (candidate) => replace(Object.fromEntries(entries.with(index, [key, candidate]))));
    }
  }
}

function* neighbours(args: Input[], parameters: readonly Parameter[]): Iterable<Candidate> {
  const restIndex = parameters.findIndex((parameter) => parameter.rest);
  for (let end = 0; end < args.length; end++) yield args.slice(0, end);
  if (restIndex >= 0) {
    for (const [start, end] of cuts(Math.max(0, args.length - restIndex))) {
      yield [...args.slice(0, restIndex + start), ...args.slice(restIndex + end)];
    }
  }
  for (const [index, value] of args.entries()) {
    yield* reductions(value, (candidate) => args.with(index, candidate));
  }
}

/** Reduce while preserving the observed change and respecting the evaluation budget. */
export async function shrink(trial: Trial, parameters: readonly Parameter[], evaluate: Evaluate,
  options: ShrinkOptions = {}, shouldStop = () => false): Promise<Finding> {
  const { maxEvaluations = 80 } = options;
  if (!Number.isSafeInteger(maxEvaluations) || maxEvaluations < 0) throw new Error("maxEvaluations must be a nonnegative integer");
  if (trial.category === "same" || trial.category === "inconclusive") throw new Error("Cannot shrink an input without a finding");

  const category = trial.category;
  const key = changeKey(trial);
  const preservesChange = (next: Trial) =>
    next.category === category && (category === "non-deterministic" || changeKey(next) === key);
  let current = trial;
  let exhausted = false;
  let uncertain = false;
  const checked = new Map<string, Trial>();

  async function probe(args: Input[]): Promise<Trial | undefined> {
    if (!acceptsArguments(parameters, args)) return undefined;
    const key = snapshotKey(args);
    const known = checked.get(key);
    if (known) return known;
    if (checked.size >= maxEvaluations || shouldStop()) {
      exhausted = true;
      return undefined;
    }
    const result = { args, ...await evaluate(args) };
    checked.set(key, result);
    return result;
  }

  search: while (!exhausted) {
    uncertain = false;
    const intervals: Interval[] = [];
    for (const candidate of neighbours(current.args, parameters)) {
      if (!Array.isArray(candidate)) {
        intervals.push(candidate);
        continue;
      }
      const next = await probe(candidate);
      if (next && preservesChange(next)) {
        current = next;
        continue search;
      }
      uncertain ||= next?.category === "inconclusive";
      if (exhausted) break;
    }
    // A difficult boundary in one position must not use up the budget before simpler edits elsewhere.
    for (const { from, to, withNumber } of intervals) {
      if (exhausted) break;
      const base = await probe(withNumber(from));
      if (!base || base.category === "inconclusive") {
        uncertain ||= base?.category === "inconclusive";
        continue;
      }
      if (preservesChange(base)) {
        current = base;
        continue search;
      }
      const integer = Number.isInteger(to);
      let pass = from;
      let fail = to;
      let best: Trial | undefined;
      while (!exhausted) {
        const midpoint = pass + (fail - pass) / 2;
        const middle = integer ? Math.trunc(midpoint) : midpoint;
        if (middle === pass || middle === fail) break;
        const next = await probe(withNumber(middle));
        if (!next || next.category === "inconclusive") {
          uncertain ||= next?.category === "inconclusive";
          break;
        }
        if (preservesChange(next)) {
          fail = middle;
          best = next;
        } else {
          pass = middle;
        }
      }
      if (best) {
        current = best;
        continue search;
      }
      // Also try local steps when a non-monotone change limits bisection.
      for (const number of [Math.trunc(to / 2), to - Math.sign(to), to / 2]) {
        if (Math.abs(number) >= Math.abs(to) || (integer && !Number.isInteger(number))) continue;
        const next = await probe(withNumber(number));
        if (next && preservesChange(next)) {
          current = next;
          continue search;
        }
        uncertain ||= next?.category === "inconclusive";
        if (exhausted) break;
      }
    }
    break;
  }
  return { ...current, category, originalArgs: trial.args, locallyMinimal: !exhausted && !uncertain };
}
