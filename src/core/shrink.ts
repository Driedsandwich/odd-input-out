import { acceptsArguments } from "./generate.ts";
import { snapshotKey } from "./snapshot.ts";
import type { Comparison, Finding, Input, Parameter, Trial } from "./types.ts";

export interface ShrinkOptions {
  /** Maximum distinct candidate evaluations for one reduction. */
  maxEvaluations?: number;
}

export type Evaluate = (args: Input[]) => Promise<Comparison>;

function* cuts(length: number): Iterable<[number, number]> {
  for (let size = length; size > 0; size = Math.floor(size / 2)) {
    for (let index = 0; index + size <= length; index++) yield [index, index + size];
  }
}

function* reductions(value: Input): Iterable<Input> {
  if (value === undefined || value === null) return;
  yield undefined;
  yield null;
  if (typeof value === "number") {
    if (Object.is(value, 0)) return;
    yield 0;
    if (Object.is(value, -0)) return;
    yield -0;
    if (!Number.isFinite(value)) {
      yield 1;
      yield -1;
      return;
    }
    const integer = Number.isInteger(value);
    const candidates = [Math.sign(value), -Math.sign(value), Math.trunc(value / 2), Math.trunc(value),
      value - Math.sign(value), value / 2, 0.5, -0.5];
    for (const candidate of candidates) {
      if (Number.isInteger(candidate) ? !integer || Math.abs(candidate) < Math.abs(value)
        : !integer && (String(candidate).length < String(value).length ||
          String(candidate).length === String(value).length && Math.abs(candidate) < Math.abs(value))) {
        yield candidate;
      }
    }
  } else if (typeof value === "string") {
    for (const [start, end] of cuts(value.length)) yield value.slice(0, start) + value.slice(end);
    for (let index = 0; index < value.length; index++) {
      for (const replacement of [" ", "0", "A", "a"]) {
        if (replacement < value[index]!) yield value.slice(0, index) + replacement + value.slice(index + 1);
      }
    }
  } else if (value === true) {
    yield false;
  } else if (Array.isArray(value)) {
    for (const [start, end] of cuts(value.length)) yield [...value.slice(0, start), ...value.slice(end)];
    for (const [index, item] of value.entries()) {
      for (const candidate of reductions(item)) yield value.with(index, candidate);
    }
  } else if (typeof value === "object") {
    const entries = Object.entries(value);
    for (const [start, end] of cuts(entries.length)) yield Object.fromEntries([...entries.slice(0, start), ...entries.slice(end)]);
    for (const [index, [key, item]] of entries.entries()) {
      for (const candidate of reductions(item)) yield Object.fromEntries(entries.with(index, [key, candidate]));
    }
  }
}

function* neighbours(args: Input[], parameters: readonly Parameter[]): Iterable<Input[]> {
  const restIndex = parameters.findIndex((parameter) => parameter.rest);
  for (let end = 0; end < args.length; end++) yield args.slice(0, end);
  if (restIndex >= 0) {
    for (const [start, end] of cuts(Math.max(0, args.length - restIndex))) {
      yield [...args.slice(0, restIndex + start), ...args.slice(restIndex + end)];
    }
  }
  for (const [index, value] of args.entries()) {
    for (const candidate of reductions(value)) yield args.with(index, candidate);
  }
}

/** Find a fixed point under the supported one-step reductions for this category. */
export async function shrink(trial: Trial, parameters: readonly Parameter[], evaluate: Evaluate,
  options: ShrinkOptions = {}): Promise<Finding> {
  const { maxEvaluations = 80 } = options;
  if (!Number.isSafeInteger(maxEvaluations) || maxEvaluations < 0) throw new Error("maxEvaluations must be a nonnegative integer");
  if (trial.category === "same") throw new Error("Cannot shrink an input without a finding");

  const category = trial.category;
  let current = trial;
  let attempts = 0;
  const seen = new Set([snapshotKey(trial.args)]);

  search: while (true) {
    for (const args of neighbours(current.args, parameters)) {
      if (!acceptsArguments(parameters, args)) continue;
      const key = snapshotKey(args);
      if (seen.has(key)) continue;
      if (attempts === maxEvaluations) return { ...current, category, originalArgs: trial.args, locallyMinimal: false };
      seen.add(key);
      attempts++;
      const result = await evaluate(args);
      if (result.category === category) {
        current = { args, ...result };
        continue search;
      }
    }
    return { ...current, category, originalArgs: trial.args, locallyMinimal: true };
  }
}
