import { afterAll, describe, expect, it } from "vitest";
import { analyse, compare, observe, snapshot } from "../src/core/index.ts";
import type { Category, Input } from "../src/core/index.ts";
import { createNodeRunner } from "../src/runner/node.ts";

const runner = createNodeRunner({ timeoutMs: 250 });
afterAll(() => runner.close());

function check(before: string, after: string, args: Input[] = []) {
  return compare(runner, analyse(before), analyse(after), args);
}

describe("isolated comparisons", () => {
  const cases: { before: string; after: string; category: Category }[] = [
    { before: 'return { b: [NaN, -0], a: 1 };', after: 'return { a: 1, b: [NaN, -0] };', category: "same" },
    { before: 'return { a: [, 1] };', after: 'return { a: [undefined, 1] };', category: "different-return" },
    { before: 'return { a: [0] };', after: 'return { a: [-0], newKey: 7 };', category: "negative-zero" },
    { before: 'return NaN;', after: 'return 0;', category: "nan" },
    { before: 'throw new Error("bad");', after: 'return "bad";', category: "one-throws" },
    { before: 'throw new RangeError("bad");', after: 'throw new TypeError("bad");', category: "different-throws" },
    { before: 'throw new Error("bad");', after: 'throw new Error("bad");', category: "same" },
    { before: 'items.push(1); return 0;', after: 'items.push(2); return 0;', category: "different-mutation" },
    { before: 'items.push(1); return 0;', after: 'items.push(1); return 0;', category: "same" },
    { before: 'return await Promise.resolve(1);', after: 'return 1;', category: "same" },
  ];
  it.each(cases)("classifies $category for $before", async ({ before, after, category }) => {
    const input: Input[] = [[]];
    const result = await check(`async function f(items: number[]) { ${before} }`,
      `async function f(items: number[]) { ${after} }`, input);
    expect(result.category).toBe(category);
    expect(input).toStrictEqual([[]]);
  });

  it("terminates an infinite loop and uses a new worker for subsequent calls", async () => {
    const before = analyse("function f() { return 1; }");
    const after = analyse("function f() { for (;;) {} }");
    const result = await compare(runner, before, after, [], { timeoutMs: 35 });
    expect(result).toMatchObject({ category: "timeout", before: { status: "completed" }, after: { status: "timeout" } });
    expect((await compare(runner, before, before, [])).category).toBe("same");
  });

  it("reports repeated observation changes as nondeterministic", async () => {
    const result = await check("function f() { return 1; }", `function f() {
      const state = globalThis as typeof globalThis & { __unstableSample?: number };
      state.__unstableSample = (state.__unstableSample ?? 0) + 1;
      return state.__unstableSample;
    }`);
    expect(result.category).toBe("non-deterministic");
    expect(result.repeats).toHaveLength(1);
  });

  it("distinguishes setup errors from throws by the subject", async () => {
    await expect(check('throw new Error("setup"); function f() { return 1; }',
      "function f() { return 1; }")).rejects.toThrow(/BEFORE runner error: setup/);
  });
});

it("observes cycles and reference identity without evaluating getters", async () => {
  const a: Record<string, unknown> = {};
  a.self = a;
  const b: Record<string, unknown> = {};
  b.self = b;
  expect(snapshot(a)).toStrictEqual(snapshot(b));
  expect(snapshot([a, a])).not.toStrictEqual(snapshot([a, b]));
  let reads = 0;
  const accessor = { get value() { reads++; return 1; } };
  await expect(observe(() => accessor, [])).rejects.toThrow(/accessor/);
  expect(reads).toBe(0);
});
