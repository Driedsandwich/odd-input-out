import { analyse } from "./analyse.ts";
import { compare } from "./compare.ts";
import type { CompareOptions } from "./compare.ts";
import { generate, inputParameters } from "./generate.ts";
import type { GenerateOptions } from "./generate.ts";
import { group } from "./group.ts";
import { shrink } from "./shrink.ts";
import type { ShrinkOptions } from "./shrink.ts";
import { snapshotKey } from "./snapshot.ts";
import type { Analysis, Finding, Group, Input, Parameter, Runner, Trial } from "./types.ts";

export type DiffOptions = GenerateOptions & CompareOptions & ShrinkOptions;
type AnalysisSummary = Omit<Analysis, "program">;

export interface DiffResult {
  before: AnalysisSummary;
  after: AnalysisSummary;
  parameters: Parameter[];
  generatedCases: number;
  /** Includes generated cases and all distinct additional shrink attempts. */
  trials: Trial[];
  findings: Finding[];
  groups: Group[];
}

function summary(analysis: Analysis): AnalysisSummary {
  return { name: analysis.name, exportName: analysis.exportName, parameters: analysis.parameters, literals: analysis.literals };
}

/** Analyse, generate, compare, reduce and group using a caller-owned runner. */
export async function diff(beforeSource: string, afterSource: string, runner: Runner,
  options: DiffOptions = {}): Promise<DiffResult> {
  const before = analyse(beforeSource);
  const after = analyse(afterSource);
  const parameters = inputParameters(before, after);
  const inputs = generate(before, after, options);
  const trials = new Map<string, Trial>();

  async function evaluate(args: Input[]): Promise<Trial> {
    const key = snapshotKey(args);
    const existing = trials.get(key);
    if (existing) return existing;
    const result = { args, ...await compare(runner, before, after, args, options) };
    trials.set(key, result);
    return result;
  }

  const generated: Trial[] = [];
  for (const input of inputs) generated.push(await evaluate(input));
  const reduced = new Map<string, Finding>();
  // Keep separate origins for grouping even when their reduced examples coincide.
  const origins: Finding[] = [];
  for (const trial of generated) {
    if (trial.category === "same") continue;
    const finding = await shrink(trial, parameters, evaluate, options);
    const key = finding.category + ":" + snapshotKey(finding.args);
    if (!reduced.has(key) || finding.locallyMinimal) reduced.set(key, finding);
    origins.push(finding);
  }
  const tried = [...trials.values()];
  return { before: summary(before), after: summary(after), parameters, generatedCases: inputs.length,
    trials: tried, findings: [...reduced.values()], groups: group(origins, tried, parameters) };
}
