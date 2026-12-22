import type { Finding, Input } from "./types.ts";

export interface ExportVitestOptions {
  /** Module specifier relative to the generated test, or a package name. */
  subjectModule?: string;
  /** Named or default export of the function under test. */
  exportName?: string;
  /** Module specifier for the installed engine's observation helper. */
  engineModule?: string;
  title?: string;
}

function expression(value: Input): string {
  if (value === undefined) return "undefined";
  if (typeof value === "number") return Object.is(value, -0) ? "-0" : String(value);
  if (Array.isArray(value)) return "[" + value.map(expression).join(", ") + "]";
  if (value !== null && typeof value === "object") return "{ " + Object.entries(value)
    .map(([key, item]) => "[" + JSON.stringify(key) + "]: " + expression(item)).join(", ") + " }";
  return JSON.stringify(value);
}

/** Generate a Vitest regression that asserts the captured BEFORE observation. */
export function exportVitest(finding: Finding, options: ExportVitestOptions = {}): string {
  const { subjectModule = "./subject.js", exportName = "default", engineModule = "behavioural-diff",
    title = "preserves BEFORE behaviour (" + finding.category + ")" } = options;
  if (finding.category === "non-deterministic" || finding.category === "timeout" || finding.before.status !== "completed") {
    throw new Error("Vitest export requires a stable, completed BEFORE/AFTER comparison");
  }
  return [
    'import { expect, it } from "vitest";',
    'import { observe } from ' + JSON.stringify(engineModule) + ';',
    'import * as subject from ' + JSON.stringify(subjectModule) + ';',
    '',
    'it(' + JSON.stringify(title) + ', async () => {',
    '  const callable: unknown = (subject as Record<string, unknown>)[' + JSON.stringify(exportName) + '];',
    '  if (typeof callable !== "function") throw new Error("Expected a callable subject export");',
    '  const args = ' + expression(finding.args) + ';',
    '  const expected = ' + JSON.stringify(finding.before.observation, null, 2).replaceAll("\n", "\n  ") + ';',
    '  expect(await observe(callable as (...args: never[]) => unknown, args)).toStrictEqual(expected);',
    '});',
    '',
  ].join("\n");
}
