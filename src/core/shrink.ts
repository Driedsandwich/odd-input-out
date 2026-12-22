import { acceptsArguments } from "./generate.ts";
import { snapshotKey } from "./snapshot.ts";
import type { Comparison, Finding, Input, Parameter, Trial } from "./types.ts";

export interface ShrinkOptions {
  /** Maximum distinct candidate evaluations for one reduction. */
  maxEvaluations?: number;
}

export type Evaluate = (args: Input[]) => Promise<Comparison>;
type Candidate = Input[] | { from: number; to: number; withNumber: (n: number) => Input[] };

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
    if (Object.is(value, 0)) return;
    yield replace(0);
    if (Object.is(value, -0)) return;
    yield replace(-0);
    if (!Number.isFinite(value)) {
      yield replace(1);
      yield replace(-1);
      return;
    }
    const integer = Number.isInteger(value);
    const truncated = Math.trunc(value);
    const sign = Math.sign(value);
    const simple = [sign, -sign, truncated, 0.5, -0.5];
    for (const candidate of simple) {
      if (Math.abs(candidate) < Math.abs(value) && (!integer || Number.isInteger(candidate))) yield replace(candidate);
    }
    yield { from: integer ? 0 : truncated, to: value, withNumber: replace };
    // Also check the original simple steps when a type or non-monotone result limits bisection.
    const steps = [Math.trunc(value / 2), value - sign, value / 2];
    for (const candidate of steps) {
      if (Math.abs(candidate) < Math.abs(value) && (!integer || Number.isInteger(candidate))) yield replace(candidate);
    }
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

/** Reduce while preserving the finding category and respecting the evaluation budget. */
export async function shrink(trial: Trial, parameters: readonly Parameter[], evaluate: Evaluate,
  options: ShrinkOptions = {}, shouldStop = () => false): Promise<Finding> {
  const { maxEvaluations = 80 } = options;
  if (!Number.isSafeInteger(maxEvaluations) || maxEvaluations < 0) throw new Error("maxEvaluations must be a nonnegative integer");
  if (trial.category === "same" || trial.category === "inconclusive") throw new Error("Cannot shrink an input without a finding");

  const category = trial.category;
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
    for (const candidate of neighbours(current.args, parameters)) {
      if (Array.isArray(candidate)) {
        const next = await probe(candidate);
        if (next?.category === category) {
          current = next;
          continue search;
        }
        uncertain ||= next?.category === "inconclusive";
      } else {
        const { from, to, withNumber } = candidate;
        const base = await probe(withNumber(from));
        if (!base || base.category === "inconclusive") {
          uncertain ||= base?.category === "inconclusive";
          continue;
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
          if (next.category === category) {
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
      }
      if (exhausted) break;
    }
    break;
  }
  return { ...current, category, originalArgs: trial.args, locallyMinimal: !exhausted && !uncertain };
}
