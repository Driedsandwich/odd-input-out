import { snapshotKey } from "./snapshot.ts";
import type { Analysis, Input, Parameter, Shape, Slot } from "./types.ts";

const numberBoundaries = [0, -0, 1, -1, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER,
  -Number.MAX_SAFE_INTEGER, 0.1 + 0.2, Number.EPSILON, Number.MIN_VALUE, 0.5, -0.5];
const stringBoundaries = ["", " ", "\t\n", "a", "A", "0", "😀", "e\u0301", "\u00e9", "\ud800", "\udc00"];
const columnLimit = 64;

export interface GenerateOptions {
  seed?: number;
  maxCases?: number;
}

export function randomSource(seed: number): () => number {
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("seed must be an unsigned 32-bit integer");
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ state >>> 15, state | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

export function unique(values: Iterable<Input>): Input[] {
  const result = new Map<string, Input>();
  for (const value of values) {
    const key = snapshotKey(value);
    if (!result.has(key)) result.set(key, value);
  }
  return [...result.values()];
}

/** Pick the BEFORE contract, filling BEFORE guesses with an AFTER annotation when available. */
export function inputParameters(before: Analysis, after: Analysis): Parameter[] {
  return before.parameters.map((parameter, index) => {
    const alternative = after.parameters[index];
    return parameter.guessed && alternative && !alternative.guessed && alternative.rest === parameter.rest
      ? { ...parameter, shape: alternative.shape, guessed: false }
      : parameter;
  });
}

type Corpus = { numbers: number[]; strings: string[] };
const emptyCorpus: Corpus = { numbers: [], strings: [] };

function roundRobin<T>(columns: T[][]): T[] {
  const result: T[] = [];
  const size = Math.max(0, ...columns.map((column) => column.length));
  for (let row = 0; row < size; row++) {
    for (const column of columns) if (row < column.length) result.push(column[row]!);
  }
  return result;
}

function record(entries: [string, Input][]): Record<string, Input> {
  return Object.fromEntries(entries);
}

function slotValues(slot: Slot, corpus: Corpus): Input[] {
  const values = examples(slot.shape, corpus);
  return slot.optional ? [...values.slice(0, 1), undefined, ...values.slice(1)] : values;
}

function examples(shape: Shape, corpus: Corpus): Input[] {
  switch (shape.kind) {
    case "number": return unique([...corpus.numbers, ...numberBoundaries]).slice(0, columnLimit);
    case "string": return unique([...corpus.strings, ...stringBoundaries]).slice(0, columnLimit);
    case "boolean": return [false, true];
    case "literal": return shape.value === 0 ? [shape.value, Object.is(shape.value, -0) ? 0 : -0] : [shape.value];
    case "union": return unique(roundRobin(shape.options.map((option) => examples(option, corpus)))).slice(0, columnLimit);
    case "array": {
      const elements = examples(shape.element, corpus);
      return unique([[], ...roundRobin([
        elements.map((item) => [item]),
        elements.map((item) => [item, item]),
        elements.slice(1).map((item) => [elements[0], item]),
      ])]).slice(0, columnLimit);
    }
    case "tuple": {
      const columns = shape.slots.map((slot) => slotValues(slot, corpus));
      const base = columns.map((column) => column[0]);
      const variants = shape.rest ? examples(shape.rest, corpus).map((item) => [...base, item]) : [];
      for (let end = base.length; end && shape.slots[end - 1]?.optional; end--) {
        variants.push(base.slice(0, end - 1));
      }
      return unique([base, ...roundRobin([
        variants, ...columns.map((column, index) => column.slice(1).map((item) => base.with(index, item))),
      ])]).slice(0, columnLimit);
    }
    case "object": {
      const fields = Object.entries(shape.fields);
      const columns = fields.map(([key, slot]) => slotValues(slot, corpus).map((value): [string, Input] => [key, value]));
      const base = fields.flatMap(([, slot], index) => slot.optional ? [] : [columns[index]![0]!]);
      return unique([record(base), ...roundRobin(fields.map(([key], index) =>
        columns[index]!.map((entry) => record([...base.filter(([oldKey]) => key !== oldKey), entry]))))])
        .slice(0, columnLimit);
    }
  }
}

function pick<T>(values: readonly T[], random: () => number): T {
  return values[Math.floor(random() * values.length)]!;
}

function randomValue(shape: Shape, random: () => number, corpus: Corpus): Input {
  switch (shape.kind) {
    case "number": {
      if (random() < 0.45) return pick([...numberBoundaries, ...corpus.numbers], random);
      const magnitude = (2 * random() - 1) * pick([10, 1000, 10 ** 8, Number.MAX_SAFE_INTEGER], random);
      return random() < 0.6 ? Math.trunc(magnitude) : magnitude;
    }
    case "string": {
      if (random() < 0.45) return pick([...stringBoundaries, ...corpus.strings], random);
      return Array.from({ length: Math.floor(random() * 10) }, () =>
        pick(["a", "Z", "x", "0", "-", "_", " ", "\t", "😀", "e\u0301"], random)).join("");
    }
    case "boolean": return random() < 0.5;
    case "literal": return pick(examples(shape, emptyCorpus), random);
    case "union": return randomValue(pick(shape.options, random), random, corpus);
    case "array": {
      const first = randomValue(shape.element, random, corpus);
      return Array.from({ length: Math.floor(random() * 6) }, (_, index) =>
        index === 0 || random() < 0.25 ? first : randomValue(shape.element, random, corpus));
    }
    case "tuple": {
      const values = shape.slots.map((slot) => slot.optional && random() < 0.25
        ? undefined : randomValue(slot.shape, random, corpus));
      while (values.length && shape.slots[values.length - 1]?.optional && random() < 0.35) values.pop();
      if (shape.rest && values.length === shape.slots.length) {
        const element = shape.rest;
        values.push(...Array.from({ length: Math.floor(random() * 4) }, () => randomValue(element, random, corpus)));
      }
      return values;
    }
    case "object": return record(Object.entries(shape.fields).flatMap(([key, slot]) => {
      if (!slot.optional) return [[key, randomValue(slot.shape, random, corpus)]];
      const chance = random();
      return chance < 0.4 ? [] : [[key, chance < 0.5 ? undefined : randomValue(slot.shape, random, corpus)]];
    }));
  }
}

function harvest(before: Analysis, after: Analysis): Corpus {
  const numbers = unique([...before.literals.numbers, ...after.literals.numbers]
    .flatMap((value) => [value, value - 1, value + 1])).filter((value): value is number => typeof value === "number");
  const strings = unique([...before.literals.strings, ...after.literals.strings].flatMap((value) => {
    const last = value.charCodeAt(value.length - 1);
    const prefix = value.slice(0, -1);
    return [value, value + "a", prefix, ...(last > 0 ? [prefix + String.fromCharCode(last - 1)] : []),
      ...(last < 0xffff ? [prefix + String.fromCharCode(last + 1)] : [])];
  })).filter((value): value is string => typeof value === "string");
  return { numbers: numbers.slice(0, columnLimit), strings: strings.slice(0, columnLimit) };
}

function columnFor(parameter: Parameter, corpus: Corpus): Input[] {
  if (!parameter.rest) return slotValues(parameter, corpus);
  return examples(parameter.shape, corpus).filter(Array.isArray);
}

function flatten(parameters: readonly Parameter[], row: Input[]): Input[] {
  return parameters.at(-1)?.rest ? [...row.slice(0, -1), ...(row.at(-1) as Input[])] : row;
}

function oneColumn(columns: Input[][]): Input[][] {
  const base = columns.map((column) => column[0]);
  return [base, ...roundRobin(columns.map((column, index) => column.slice(1).map((value) => base.with(index, value))))];
}

function* pairs(columns: Input[][], anchor: Input[]): Iterable<Input[]> {
  const combinations = columns.map((column, index) => column.map((value) => anchor.with(index, value)));
  const width = Math.max(0, ...columns.map((column) => column.length));
  // Visit all pairs of columns for each pair of values before moving deeper into their corpora.
  for (let diagonal = 0; diagonal < 2 * width - 1; diagonal++) {
    for (let x = 0; x < width; x++) {
      const y = diagonal - x;
      if (y < 0 || y >= width) continue;
      for (let i = 0; i < columns.length; i++) {
        const left = combinations[i]?.[x];
        if (!left) continue;
        for (let j = i + 1; j < columns.length; j++) {
          const right = columns[j]!;
          if (y < right.length) yield left.with(j, right[y]);
        }
      }
    }
  }
}

/** Generate deterministic, distinct argument lists in exploration order. */
export function generate(before: Analysis, after: Analysis, options: GenerateOptions = {}): Input[][] {
  const { seed = 0, maxCases = 120 } = options;
  if (!Number.isSafeInteger(maxCases) || maxCases < 1) throw new Error("maxCases must be a positive integer");
  const random = randomSource(seed);
  const parameters = inputParameters(before, after);
  const corpus = harvest(before, after);
  const boundary = parameters.map((parameter) => columnFor(parameter, emptyCorpus));
  const harvested = parameters.map((parameter) => columnFor(parameter, corpus));
  const anchor = boundary.map((column) => column[0]);
  const output: Input[][] = [];
  const seen = new Set<string>();

  function add(row: Input[], limit: number) {
    if (output.length >= limit || !acceptsArguments(parameters, row)) return;
    const key = snapshotKey(row);
    if (!seen.has(key)) {
      seen.add(key);
      output.push(row);
    }
  }

  const boundaryLimit = Math.ceil(maxCases * 0.5);
  const literalLimit = Math.ceil(maxCases * 0.75);
  let required = parameters.length;
  if (parameters.at(-1)?.rest) required--;
  while (required && parameters[required - 1]?.optional) required--;
  add(flatten(parameters, anchor), boundaryLimit);
  for (let end = parameters.length - 1; end >= required; end--) add(anchor.slice(0, end), boundaryLimit);
  for (const row of oneColumn(boundary)) add(flatten(parameters, row), boundaryLimit);
  for (const row of oneColumn(harvested)) add(flatten(parameters, row), literalLimit);

  const pairwise = pairs(boundary.map((column, index) =>
    unique([column[0], ...harvested[index]!.slice(0, 2), ...column.slice(1, 5)]).slice(0, 7)), anchor)[Symbol.iterator]();
  for (let attempt = 0; attempt < maxCases * 8 && output.length < maxCases; attempt++) {
    const pair = pairwise.next();
    if (!pair.done) add(flatten(parameters, pair.value), maxCases);
    const row = parameters.map((parameter) => parameter.optional && random() < 0.2
      ? undefined : randomValue(parameter.shape, random, corpus));
    if (parameters.at(-1)?.rest && !Array.isArray(row.at(-1))) row[row.length - 1] = [];
    add(flatten(parameters, row), maxCases);
  }
  return output;
}

/** Check the supported shape, including presence of required fields and tuple slots. */
export function accepts(shape: Shape, value: Input): boolean {
  switch (shape.kind) {
    case "number":
    case "string":
    case "boolean": return typeof value === shape.kind;
    case "literal": return Object.is(shape.value, value) || (shape.value === 0 && value === 0);
    case "union": return shape.options.some((option) => accepts(option, value));
    case "array": return Array.isArray(value) && value.every((item) => accepts(shape.element, item));
    case "tuple": return Array.isArray(value) && shape.slots.every((slot, index) =>
      slot.optional && value[index] === undefined || index < value.length && accepts(slot.shape, value[index])) &&
      (value.length <= shape.slots.length || Boolean(shape.rest &&
        value.slice(shape.slots.length).every((item) => accepts(shape.rest!, item))));
    case "object": return value !== null && typeof value === "object" && !Array.isArray(value) &&
      Object.entries(shape.fields).every(([key, slot]) =>
        slot.optional && (!Object.hasOwn(value, key) || value[key] === undefined) ||
        Object.hasOwn(value, key) && accepts(slot.shape, value[key])) &&
      Object.keys(value).every((key) => Object.hasOwn(shape.fields, key));
  }
}

export function acceptsArguments(parameters: readonly Parameter[], args: Input[]): boolean {
  return (parameters.at(-1)?.rest || args.length <= parameters.length) && parameters.every((parameter, index) => {
    if (parameter.rest) return accepts(parameter.shape, args.slice(index));
    if (parameter.optional && args[index] === undefined) return true;
    return index < args.length && accepts(parameter.shape, args[index]);
  });
}
