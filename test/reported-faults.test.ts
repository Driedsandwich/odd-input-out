import { spawnSync } from "node:child_process";
import type { SpawnSyncReturns } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vitest";
import { analyse, compare, diff, observe, shrink, snapshot } from "../src/core/index.ts";
import type { Input, RunResult, Runner } from "../src/core/index.ts";
import { createNodeRunner } from "../src/runner/node.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const runner = createNodeRunner({ timeoutMs: 250 });
afterAll(() => runner.close());

function withCli(before: string, after: string, check: (
  run: (...args: string[]) => SpawnSyncReturns<string>, directory: string,
) => void) {
  const directory = mkdtempSync(join(root, "test", "reported-"));
  try {
    const files = [join(directory, "before.ts"), join(directory, "after.ts")];
    writeFileSync(files[0]!, before);
    writeFileSync(files[1]!, after);
    check((...args) => spawnSync(process.execPath, ["src/cli.ts", ...files, ...args],
      { cwd: root, encoding: "utf8", timeout: 15_000 }), directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

it.each([
  ["return x + 1", "return"],
  ['throw new Error("bad")', "throw"],
])("detects a thenable change when the body is %s", async (body, kind) => {
  const source = `export function f(x: number){ ${body} }`;
  const result = await compare(runner, analyse(source), analyse(source.replace("function", "async function")), [1]);
  expect(result).toMatchObject({ category: "different-async",
    before: { status: "completed", observation: { thenable: false, outcome: { kind } } },
    after: { status: "completed", observation: { thenable: true, outcome: { kind } } } });
});

it("settles a custom thenable with its original receiver and reads its getter once", async () => {
  const sync = "export function f() { return 1; }";
  const custom = `export function f() {
    let reads = 0;
    return { value: 1, get then() {
      if (++reads !== 1) throw new Error("then was read twice");
      return function(resolve) { resolve(this.value); };
    } };
  }`;
  expect(await compare(runner, analyse(sync), analyse(custom), [])).toMatchObject({
    category: "different-async", after: { status: "completed",
      observation: { thenable: true, outcome: { kind: "return", value: 1 } } },
  });
});

it("keeps prototype changes on the BEFORE side", async () => {
  const before = "export function f(xs: number[]) { Array.prototype.last = function () { return this.at(-1); }; return xs.last(); }";
  const after = "export function f(xs: number[]) { return xs.last(); }";
  expect((await compare(runner, analyse(before), analyse(after), [[1]])).category).toBe("one-throws");
});

it.each(["null", "undefined"])("uses fallback inputs alongside %s and displays guesses", (nullable) => {
  withCli(`export const pick = (a, b) => a === ${nullable} ? b : a;`,
    `export const pick = (a, b) => a === ${nullable} ? b : String(a);`, (cli) => {
      const result = cli("--cases", "24");
      expect(result.status).toBe(1);
      expect(result.stdout).toMatch(new RegExp(`Guessed parameter types.*a.*${nullable}.*number.*string.*boolean.*b`, "s"));
    });
});

it("counts two-sided timeouts without shrinking them", () => {
  const sumTo = "export function sumTo(n: number) { let sum = 0; for (let i = 1; i <= n; i++) sum += i; return sum; }";
  withCli(sumTo, sumTo, (cli) => {
    const result = cli("--json", "--cases", "12", "--timeout-ms", "30");
    expect(result.status).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.findings).toEqual([]);
    expect(report.inconclusive).toBeGreaterThan(0);
    expect(report.trials).toHaveLength(report.generatedCases);
    expect(report.trials.filter((trial: { category: string }) => trial.category === "inconclusive"))
      .toHaveLength(report.inconclusive);
  });
});

it("prints an all-inconclusive report and exits 2", () => {
  const loop = "export function f() { for (;;) {} }";
  withCli(loop, loop, (cli) => {
    const result = cli("--timeout-ms", "30");
    expect(result.status).toBe(2);
    expect(result.stdout).toMatch(/1 inconclusive.*All inputs were inconclusive/s);
    const json = cli("--timeout-ms", "30", "--json");
    expect(json.status).toBe(2);
    expect(JSON.parse(json.stdout)).toMatchObject({ status: "inconclusive", inconclusive: 1, findings: [] });
  });
});

it.each([false, true])("retries a one-sided timeout once (persistent: %s)", async (persistent) => {
  const before = analyse("export function f() { return 1; }");
  const after = analyse("export function f() { return 2; }");
  const done: RunResult = { status: "completed", observation: await observe(() => 1, [], { recordThenable: true }) };
  let beforeCalls = 0;
  let afterCalls = 0;
  const fake: Runner = {
    async run(program) {
      if (program === before.program) {
        beforeCalls++;
        return done;
      }
      afterCalls++;
      return persistent || afterCalls === 1 ? { status: "timeout" } : done;
    },
    async close() {},
  };
  expect((await compare(fake, before, after, [])).category).toBe(persistent ? "timeout" : "same");
  expect(beforeCalls).toBe(2);
  expect(afterCalls).toBe(2);
});

it("prints inputs, outcomes, local minimality, and the size of a group without a predicate", () => {
  withCli("export const f = (n: number) => n > 10 ** 3 ? 1 : 0;",
    "export const f = (n: number) => n > 10 ** 3 ? 2 : 0;", (cli) => {
      const result = cli();
      expect(result.status).toBe(1);
      expect(result.stdout).toMatch(/different-return.*f\(1001\).*before return 1.*after return 2.*locally minimal/is);
      expect(result.stdout).toMatch(/no separating predicate.*\b\d+ findings?/);
    });
});

it("reduces the numeric threshold to 1001 for every finite example", async () => {
  const report = await diff("export const f = (n: number) => n > 10 ** 3 ? 1 : 0;",
    "export const f = (n: number) => n > 10 ** 3 ? 2 : 0;", runner);
  expect(report.findings.filter(({ args: [n] }) => Number.isFinite(n))).toMatchObject([
    { category: "different-return", args: [1001], locallyMinimal: true },
  ]);
});

it.each([
  ["items: number[]", "items.some(n => n < 0)", [[8, -10, 12, 15]], [[-1]]],
  ["text: string", 'text.includes("😀")', ["before😀after"], ["😀"]],
] as const)("keeps %s reduction quality", async (parameter, expression, args, reduced) => {
  const before = analyse(`export function f(${parameter}) { return ${expression}; }`);
  const after = analyse(`export function f(${parameter}) { return false; }`);
  const evaluate = (input: Input[]) => compare(runner, before, after, input);
  const input: Input[] = args.map((value) => typeof value === "string" ? value : [...value]);
  expect(await shrink({ args: input, ...await evaluate(input) }, before.parameters, evaluate))
    .toMatchObject({ args: reduced, locallyMinimal: true });
});

it("records returned function shapes and continues past unknown values", async () => {
  const before = `export function make(n: 0 | 1 | 2 | 3) {
    if (n === 1) return Symbol("unrecordable");
    if (n === 2) return new (class Example { #private = 1; })();
    return { n, double: () => n * 2 };
  }`;
  const after = before.replace("{ n, double", "{ n: n + 1, double");
  const report = await diff(before, after, runner);
  expect(report.inconclusive).toBe(2);
  expect(report.trials).toEqual(expect.arrayContaining([
    expect.objectContaining({ args: [1], category: "inconclusive", reason: expect.stringMatching(/symbol/i) }),
    expect.objectContaining({ args: [2], category: "inconclusive", reason: expect.stringMatching(/unsupported object/i) }),
  ]));
  expect(report.findings).toEqual(expect.arrayContaining([
    expect.objectContaining({ args: [0], before: { status: "completed", observation: expect.objectContaining({
      outcome: { kind: "return", value: { type: "object", entries: [["double", { type: "function" }], ["n", 0]] } },
    }) } }),
  ]));
  expect(report.trials).toContainEqual(expect.objectContaining({ args: [3], category: "different-return" }));
  expect(await compare(runner, analyse(before), analyse(before.replace("n * 2", "n * 99")), [0])).toMatchObject({
    category: "same", before: { status: "completed", observation: { outcome: {
      kind: "return", value: { type: "object", entries: [["double", { type: "function" }], ["n", 0]] },
    } } },
  });
});

it("writes exactly one JSON object when the subject logs", () => {
  withCli('console.log("setup"); export function f(x: number) { console.log("subject", x); return x + 1; }',
    "export function f(x: number) { return x; }", (cli) => {
      const result = cli("--json", "--cases", "4");
      expect(result.status).toBe(1);
      expect(JSON.parse(result.stdout)).toMatchObject({ status: "ok", findings: expect.any(Array) });
    });
});

it("preserves the report and the existing test on a second export", () => {
  withCli("export function f() { return 1; }", "export function f() { return 2; }", (cli, directory) => {
    const target = join(directory, "f.test.ts");
    expect(cli("--export-vitest", target).status).toBe(1);
    const original = readFileSync(target, "utf8");
    const second = cli("--export-vitest", target, "--json");
    expect(second.status).toBe(1);
    expect(JSON.parse(second.stdout)).toMatchObject({ findings: [{ category: "different-return" }],
      testExport: { status: "unavailable", reason: expect.stringMatching(/already exists/) } });
    const third = cli("--export-vitest", target);
    expect(third.stdout).toMatch(/Vitest test file was not written.*already exists/s);
    expect(readFileSync(target, "utf8")).toBe(original);
  });
});

it("selects a named export and lists candidates when the choice is missing or invalid", () => {
  const before = "export function f(x: number) { return x + 1; } export function g(x: number) { return x; }";
  withCli(before, before.replace("x + 1", "x + 2"), (cli) => {
    expect(cli().stderr).toMatch(/--function.*\bf\b.*\bg\b/s);
    expect(cli("--function", "missing").stderr).toMatch(/missing.*\bf\b.*\bg\b/s);
    expect(cli("--function", "g", "--cases", "4").status).toBe(0);
    expect(cli("--function", "f", "--cases", "4").status).toBe(1);
  });
});

it("guesses inputs for any, unknown and a type parameter inside an array", async () => {
  const before = "export function f<T>(x: any, y: unknown, xs: T[]) { return [x * 2, y, xs.length]; }";
  const result = await diff(before, before.replace("xs.length", "xs.length + 1"), runner, { maxCases: 12 });
  expect(result.parameters).toMatchObject([
    { name: "x", guessed: true, shape: { kind: "number" } },
    { name: "y", guessed: true, shape: { kind: "union" } },
    { name: "xs", guessed: true, shape: { kind: "array", element: { kind: "union" } } },
  ]);
  expect(result.findings.length).toBeGreaterThan(0);
});

it.each(["Record<string, number>", "Date", "() => void"])("names the unsupported parameter for %s", (type) => {
  expect(() => analyse(`export function f(value: ${type}) {}`)).toThrow(/Parameter "value".*unsupported/i);
});

it("mentions ignored object order once and does not classify it as a difference", () => {
  const before = "export const f = (n: number) => ({ b: { y: n, x: n }, a: 1 });";
  const after = "export const f = (n: number) => ({ a: 1, b: { x: n, y: n } });";
  withCli(before, after, (cli) => {
    const result = cli("--cases", "6");
    expect(result.status).toBe(0);
    expect(result.stdout.match(/Object property order differed.*ignored/gi)).toHaveLength(1);
  });
  withCli(before, before, (cli) => {
    expect(cli("--cases", "6").stdout).not.toMatch(/Object property order differed/i);
  });
});

it("keeps object snapshots canonical", () => {
  expect(snapshot({ b: 1, a: 2 })).toEqual(snapshot({ a: 2, b: 1 }));
});

it("preserves the two-argument observation shape in previously generated tests", async () => {
  expect(await observe(async () => 1, [])).toStrictEqual({
    outcome: { kind: "return", value: 1 }, argumentsAfter: snapshot([]),
  });
});
