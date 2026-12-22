import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vitest";
import { analyse, compare, diff, shrink } from "../src/core/index.ts";
import { createNodeRunner } from "../src/runner/node.ts";
import { samples } from "../src/samples/index.ts";

const runner = createNodeRunner({ timeoutMs: 250 });
afterAll(() => runner.close());

const topBefore = "export function top(xs: number[]): number[] { return xs.sort((a, b) => b - a).slice(0, 2); }";
const topAfter = "export function top(xs: number[]): number[] { return [...xs].sort((a, b) => b - a).slice(0, 2); }";
const pagesBefore = "export function pages(total: number, size: number) { return Math.ceil(total / size) || 1; }";
const pagesAfter = "export function pages(total: number, size: number) { return Math.floor((total + size - 1) / size); }";

it.each([Number.MIN_VALUE, 7.940933880509067e-24, Number.MAX_VALUE])(
  "uses 1 instead of %s to show the same reorder", async (value) => {
    const before = analyse(topBefore);
    const after = analyse(topAfter);
    const evaluate = (args: Parameters<typeof compare>[3]) => compare(runner, before, after, args);
    const args = [[0, value]];
    expect(await shrink({ args, ...await evaluate(args) }, before.parameters, evaluate))
      .toMatchObject({ args: [[0, 1]], category: "different-mutation", locallyMinimal: true });
  },
);

it("reports one readable top finding and retains its distinct reduced inputs", async () => {
  const report = await diff(topBefore, topAfter, runner, { maxCases: 120 });
  expect(report.findings).toMatchObject([{ category: "different-mutation", args: [[0, 1]],
    reducedInputCount: expect.any(Number), reducedInputs: expect.arrayContaining([[[0, 1]]]) }]);
  const [finding] = report.findings;
  expect(finding?.reducedInputCount).toBe(finding?.reducedInputs.length);
  expect(finding?.reducedInputs.every(([array]) => Array.isArray(array) && array.length === 2
    && array.every((item) => typeof item === "number" && Math.abs(item) <= 1))).toBe(true);
});

it("keeps one finding for the first-priority sample at 120 cases", async () => {
  const sample = samples.find(({ id }) => id === "first-priority")!;
  const report = await diff(sample.before, sample.after, runner, { maxCases: 120 });
  expect(report.findings).toMatchObject([{ category: "different-mutation", args: [[0, -1]] }]);
});

it("keeps distinct pagination transitions and merges equivalent NaN examples", async () => {
  const report = await diff(pagesBefore, pagesAfter, runner, { maxCases: 120 });
  const kind = (value: unknown) => {
    if (typeof value === "number") return "finite";
    if (value && typeof value === "object" && "value" in value) {
      return value.value === "NaN" ? "NaN" : "infinite";
    }
    throw new Error("Expected a numeric observation");
  };
  const changes = report.findings.map(({ before, after }) => {
    if (before.status !== "completed" || after.status !== "completed") throw new Error("Expected completed calls");
    const a = before.observation.outcome.value;
    const b = after.observation.outcome.value;
    return typeof a === "number" && typeof b === "number" ? (b < a ? "finite decrease" : "finite increase")
      : kind(a) + " → " + kind(b);
  });
  expect(changes.sort()).toEqual([
    "finite decrease", "finite increase", "finite → NaN", "finite → infinite",
    "infinite → NaN", "infinite → finite", "infinite → infinite",
  ]);
});

it.each([
  ["integer edge", "(x: number) => x > 10 ** 3 ? 1 : 0", "(x: number) => x > 10 ** 3 ? 2 : 0", [1001]],
  ["short decimal", "(x: number) => x > 0 && x < 0.2", "(x: number) => false", [0.1]],
  ["NaN input", "(x: number) => Number.isNaN(x)", "(x: number) => false", [NaN]],
  ["infinite input", "(x: number) => x === Infinity", "(x: number) => false", [Infinity]],
  ["signed-zero input", "(x: number) => Object.is(x, -0)", "(x: number) => false", [-0]],
])("reports one change for %s", async (_name, before, after, args) => {
  const report = await diff(before, after, runner);
  expect(report.findings).toMatchObject([{ category: "different-return", args }]);
});

it("keeps a short decimal outside the usual fractions when it still shows the change", async () => {
  const before = analyse("(x: number) => x > 0.65 && x < 0.8");
  const after = analyse("(x: number) => false");
  const evaluate = (args: Parameters<typeof compare>[3]) => compare(runner, before, after, args);
  const args = [0.79999999999];
  expect(await shrink({ args, ...await evaluate(args) }, before.parameters, evaluate))
    .toMatchObject({ args: [0.7], category: "different-return", locallyMinimal: true });
});

it.each([
  ["writes different arguments",
    "(left: number[], right: number[], first: boolean) => 0",
    `(left: number[], right: number[], first: boolean) => {
      const target = first ? left : right;
      if (target.length === 0) target.push(0);
      return 0;
    }`, "different-mutation"],
  ["throws different messages",
    "(short: boolean) => 0",
    `(short: boolean) => { throw new RangeError(short ? "invalid size" : "invalid total"); }`, "one-throws"],
  ["returns different types",
    "(named: boolean) => false",
    `(named: boolean) => named ? "yes" : 1`, "different-return"],
])("reports two independent changes when it %s", async (_name, before, after, category) => {
  const report = await diff(before, after, runner);
  expect(report.findings.map((finding) => finding.category)).toEqual([category, category]);
});

it.each([
  ["array sum", "(xs: number[]) => xs.reduce((sum, x) => sum + x, 0)",
    "(xs: number[]) => { let sum = 0; for (const x of xs) sum += x; return sum; }"],
  ["tuple selection", "(pair: [string, boolean]) => pair[1] ? pair[0] : ''",
    "([label, enabled]: [string, boolean]) => enabled ? label : ''"],
])("reports no findings for an equivalent %s rewrite", async (_name, before, after) => {
  const report = await diff(before, after, runner);
  expect(report.findings).toEqual([]);
  expect(report.trials.every((trial) => trial.category === "same")).toBe(true);
});

it("keeps different error types with the same message separate", async () => {
  const report = await diff("(small: boolean) => 0",
    '(small: boolean) => { throw small ? new TypeError("invalid") : new RangeError("invalid"); }', runner);
  expect(report.findings.map(({ category }) => category)).toEqual(["one-throws", "one-throws"]);
});

it("keeps an array reorder separate from an overwrite of the same argument", async () => {
  const report = await diff("(xs: [number, number], reorder: boolean) => 0",
    `(xs: [number, number], reorder: boolean) => {
      if (reorder) xs.reverse();
      else xs[0] = undefined;
      return 0;
    }`, runner);
  expect(report.findings.map(({ category }) => category)).toEqual(["different-mutation", "different-mutation"]);
});

function cli(before: string, after: string, ...flags: string[]) {
  const directory = mkdtempSync(join(tmpdir(), "reduced-findings-"));
  try {
    const files = [join(directory, "before.ts"), join(directory, "after.ts")];
    writeFileSync(files[0]!, before);
    writeFileSync(files[1]!, after);
    const run = spawnSync(process.execPath, ["src/cli.ts", ...files, "--cases", "120", ...flags], {
      cwd: fileURLToPath(new URL("../", import.meta.url)), encoding: "utf8", timeout: 12_000,
    });
    expect(run.status, run.stderr).toBe(1);
    return run.stdout;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

it("prints the function call, readable outcomes and changed argument for top", () => {
  const output = cli(topBefore, topAfter);
  expect(output).toMatch(/1 reduced finding\b/);
  expect(output).toMatch(/different-mutation.*top\(\[0, 1\]\).*\b\d+ reduced inputs?/);
  expect(output).toContain("Before return [1, 0]");
  expect(output).toContain("argument 1 became [1, 0]");
  expect(output).toContain("After return [1, 0]");
  expect(output).not.toContain('"type"');
});

it("keeps tagged JSON and includes the merged evidence", () => {
  const output = JSON.parse(cli(topBefore, topAfter, "--json"));
  expect(output.findings).toHaveLength(1);
  const [finding] = output.findings;
  expect(finding.reducedInputCount).toBe(finding.reducedInputs.length);
  expect(finding).toMatchObject({ args: { type: "array" }, before: { status: "completed" } });
  expect(finding.reducedInputs).toContainEqual(finding.args);
  expect(output.groups.flatMap((group: { findings: unknown[] }) => group.findings)).toContainEqual(finding);
});

it("renders nested special values, sparse holes and explicit undefined in text", () => {
  const before = "export function read() { return [{ values: [, undefined, -0, NaN, Infinity] }]; }";
  const after = "export function read() { return undefined; }";
  const output = cli(before, after);
  expect(output).toContain('read()');
  expect(output).toContain('Before return [{ "values": [<hole>, undefined, -0, NaN, Infinity] }]');
  expect(output).toContain('After return undefined');
});
