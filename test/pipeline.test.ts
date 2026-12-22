import { afterAll, expect, it } from "vitest";
import { analyse, compare, diff, group, shrink, snapshot } from "../src/core/index.ts";
import type { Finding, Input } from "../src/core/index.ts";
import { createNodeRunner } from "../src/runner/node.ts";
import { samples } from "../src/samples/index.ts";

const runner = createNodeRunner({ timeoutMs: 250 });
afterAll(() => runner.close());

it.each(samples)("matches the expected finding for $id", async ({ before, after, expected }) => {
  const report = await diff(before, after, runner, { seed: 51, maxCases: 90 });
  const witness = await compare(runner, analyse(before), analyse(after), expected.witness);
  expect(witness.category).toBe(expected.category);
  if (expected.category === "same") {
    expect(report.findings).toEqual([]);
    expect(report.groups).toEqual([]);
    expect(report.trials.every((trial) => trial.category === "same")).toBe(true);
  } else {
    expect(report.findings.length).toBeGreaterThan(0);
    expect(report.findings.every((finding) => finding.category === expected.category)).toBe(true);
    expect(report.findings.some((finding) => finding.locallyMinimal)).toBe(true);
  }
}, 20_000);

it("matches an independent exhaustive truth table on a three-boolean domain", async () => {
  const before = "export const gate = (a: boolean, b: boolean, c: boolean) => a && c && !b;";
  const after = "export const gate = (a: boolean, b: boolean, c: boolean) => (a || c) && !b;";
  const report = await diff(before, after, runner, { maxCases: 32 });
  const expectedFailures: boolean[][] = [];
  for (let mask = 0; mask < 8; mask++) {
    const a = (mask & 1) !== 0;
    const b = (mask & 2) !== 0;
    const c = (mask & 4) !== 0;
    // The refactor adds precisely the rows with one enabled endpoint and an open gate.
    if (!b && a !== c) expectedFailures.push([a, b, c]);
  }
  const keys = (rows: Input[][]) => rows.map((row) => JSON.stringify(snapshot(row))).sort();
  expect(report.generatedCases).toBe(8);
  expect(keys(report.trials.filter((trial) => trial.category !== "same").map((trial) => trial.args)))
    .toEqual(keys(expectedFailures));
});

it("reduces an input while preserving its category and discloses budget exhaustion", async () => {
  const before = analyse("function f(items: number[]) { return items.some((item) => item < 0); }");
  const after = analyse("function f(items: number[]) { return false; }");
  const args = [[8, -10, 12, 15]];
  const evaluate = (input: Input[]) => compare(runner, before, after, input);
  const trial = { args, ...await evaluate(args) };
  const minimal = await shrink(trial, before.parameters, evaluate);
  expect(minimal).toMatchObject({ category: "different-return", args: [[-1]], locallyMinimal: true });
  expect(await shrink(trial, before.parameters, evaluate, { maxEvaluations: 0 }))
    .toMatchObject({ args, locallyMinimal: false });
});

it("checks grouping against observed passes and reports when no tested predicate fits", async () => {
  const before = "function f(items: number[]) { return items.length === 0; }";
  const after = "function f(items: number[]) { return false; }";
  const report = await diff(before, after, runner, { maxCases: 22 });
  expect(report.groups).toMatchObject([{ category: "different-return", predicate: "items is empty", matchingTrials: 1 }]);

  const parameter = analyse("function f(rate: number) {}").parameters;
  const observations = await compare(runner, analyse("() => 1"), analyse("() => 2"), []);
  const finding: Finding = { ...observations, category: "different-return", args: [2], locallyMinimal: true };
  expect(group([finding], [{ ...observations, category: "same", args: [3] }], parameter))
    .toMatchObject([{ predicate: null }]);
});

it.each([
  ["shipping-total", [[]]],
  ["service-fee", [5000]],
  ["label-initial", ["😀"]],
  ["first-priority", [[0, -1]]],
  ["round-offset", [-0]],
  ["require-reference", [""]],
  ["active-tags", null],
  ["normalise-label", null],
] as const)("pins a reduced example from the full diff for %s", async (id, expected) => {
  const sample = samples.find((item) => item.id === id)!;
  const report = await diff(sample.before, sample.after, runner, { seed: 51, maxCases: 90 });
  if (expected === null) {
    expect(report.findings).toEqual([]);
    expect(report.trials.every((trial) => trial.category === "same")).toBe(true);
  } else {
    expect(report.findings.find((finding) => finding.locallyMinimal)).toMatchObject({
      category: sample.expected.category, args: expected,
    });
  }
}, 20_000);
