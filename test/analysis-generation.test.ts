import { describe, expect, it } from "vitest";
import { analyse, generate, snapshot } from "../src/core/index.ts";

describe("source analysis and deterministic inputs", () => {
  it("resolves local types, exported aliases, helpers, and optional tuple slots", () => {
    const result = analyse(`
      type Mode = "safe" | "fast" | null | undefined;
      interface Base { enabled: boolean }
      interface Request extends Base { mode?: Mode; entries: readonly [number, label?: string]; flags: ReadonlyArray<true> }
      function helper() { return -713; }
      const check = ({ entries }: Request, code?: 17 | -23) => entries[0] > helper() && code !== -23;
      export { check as review };
    `);
    expect(result.exportName).toBe("review");
    expect(result.parameters[0]).toMatchObject({
      name: "arg1", guessed: false, shape: { kind: "object", fields: {
        enabled: { optional: false, shape: { kind: "boolean" } },
        mode: { optional: true, shape: { kind: "union", options: [
          { kind: "literal", value: "safe" }, { kind: "literal", value: "fast" },
          { kind: "literal", value: null }, { kind: "literal", value: undefined },
        ] } },
        entries: { shape: { kind: "tuple", slots: [
          { optional: false, shape: { kind: "number" } }, { optional: true, shape: { kind: "string" } },
        ] } },
        flags: { shape: { kind: "array", element: { kind: "literal", value: true } } },
      } },
    });
    expect(result.parameters[1]).toMatchObject({ optional: true, guessed: false });
    expect(result.literals.numbers).toEqual(expect.arrayContaining([-713, 17, -23]));
    expect(result.literals.numbers).not.toContain(713);
  });

  it("identifies common unannotated usages and preserves inference metadata", () => {
    const result = analyse(`function calculate(settings, items, phrase, active, units) {
      if (active) return settings.rate * units + items.map(x => x).length + phrase.trim().length;
      return 0;
    }`);
    expect(result.parameters.map((parameter) => parameter.guessed)).toEqual([true, true, true, true, true]);
    expect(result.parameters.map((parameter) => parameter.shape.kind)).toEqual(["object", "array", "string", "boolean", "number"]);
    expect(result.parameters[0]?.shape).toMatchObject({ fields: { rate: { shape: { kind: "number" } } } });
    expect(analyse("export default (id: string) => id").exportName).toBe("default");
    expect(analyse("(value: number) => value + 1").exportName).toBeNull();
  });

  it("rejects ambiguous entry points and unsupported annotated types", () => {
    expect(() => analyse("export const a = () => 1; export const b = () => 2;")).toThrow(/one exported function/);
    expect(() => analyse("function f(input: Record<string, number>) { return input; }")).toThrow(/Unsupported input type/);
    expect(() => analyse("import x from 'package'; export default () => x")).toThrow(/self-contained/);
  });

  it("places boundaries before literals, harvests both versions, and repeats a seed", () => {
    const before = analyse('export const f = (n: number, label: string) => n === 302 || label === "draft";');
    const after = analyse('export const f = (n: number, label: string) => n === -801 || label === "ready";');
    const cases = generate(before, after, { seed: 84, maxCases: 120 });
    expect(cases.slice(0, 3)).toStrictEqual([[0, ""], [-0, ""], [0, " "]]);
    const numbers = cases.map(([value]) => value);
    const strings = cases.map(([, value]) => value);
    for (const boundary of [0, -0, NaN, Infinity, Number.MAX_SAFE_INTEGER, 0.1 + 0.2, 301, 302, 303, -802, -801, -800]) {
      expect(numbers.some((value) => Object.is(value, boundary))).toBe(true);
    }
    for (const string of ["", " ", "😀", "e\u0301", "\ud800", "draft", "ready"]) expect(strings).toContain(string);
    expect(strings).not.toContain(null);
    expect(strings).not.toContain(undefined);
    expect(cases.map(snapshot)).toStrictEqual(generate(before, after, { seed: 84 }).map(snapshot));
    expect(cases.map(snapshot)).not.toStrictEqual(generate(before, after, { seed: 85 }).map(snapshot));
  });

  it("keeps omitted arguments, explicit undefined and typed rest tuples distinct", () => {
    const optional = analyse("function f(value?: true | null) { return value; }");
    expect(generate(optional, optional)).toStrictEqual([[true], [], [undefined], [null]]);
    const rest = analyse('function f(...items: [number, ...("x" | "y")[]]) { return items; }');
    const inputs = generate(rest, rest);
    expect(inputs.every(([first, ...tail]) => typeof first === "number" && tail.every((item) => item === "x" || item === "y"))).toBe(true);
    expect(inputs).toContainEqual([0, "x"]);
    expect(inputs).toContainEqual([0, "y"]);
  });
});
