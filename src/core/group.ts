import { snapshotKey } from "./snapshot.ts";
import type { Finding, Group, Input, Parameter, Trial } from "./types.ts";

type Path = (string | number)[];
type Check = { label: string; test: (value: Input, present: boolean) => boolean };

function read(args: Input[], path: Path): { value: Input; present: boolean } {
  let value: Input = args;
  for (const key of path) {
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, key)) return { value: undefined, present: false };
    value = (value as Record<string, Input>)[String(key)];
  }
  return { value, present: true };
}

const isNumber = (value: Input): value is number => typeof value === "number";
const checks: Check[] = [
  { label: "is empty", test: (value) => (typeof value === "string" || Array.isArray(value)) && value.length === 0 },
  { label: "< 0", test: (value) => isNumber(value) && value < 0 },
  { label: "> 0", test: (value) => isNumber(value) && value > 0 },
  { label: "is -0", test: (value) => Object.is(value, -0) },
  { label: "is +0", test: (value) => Object.is(value, 0) },
  { label: "is NaN", test: (value) => Number.isNaN(value) },
  { label: "is infinite", test: (value) => value === Infinity || value === -Infinity },
  { label: "is missing", test: (_value, present) => !present },
  { label: "is undefined", test: (value, present) => present && value === undefined },
  { label: "is null", test: (value) => value === null },
  { label: "is false", test: (value) => value === false },
  { label: "is true", test: (value) => value === true },
  { label: "is whitespace only", test: (value) => typeof value === "string" && /^\s+$/u.test(value) },
  { label: "has duplicates", test: (value) => Array.isArray(value) && new Set(value.map(snapshotKey)).size < value.length },
  { label: "has one element", test: (value) => Array.isArray(value) && value.length === 1 },
  { label: "is nonempty", test: (value) => (typeof value === "string" || Array.isArray(value)) && value.length > 0 },
  { label: "is a number", test: isNumber },
  { label: "is a string", test: (value) => typeof value === "string" },
  { label: "is an array", test: Array.isArray },
];

function pathsFrom(trials: Trial[], parameters: readonly Parameter[]): Path[] {
  const paths = new Map<string, Path>();
  function visit(value: Input, path: Path) {
    if (paths.size >= 80 || path.length > 4) return;
    paths.set(JSON.stringify(path), path);
    if (Array.isArray(value)) value.slice(0, 3).forEach((item, index) => visit(item, [...path, index]));
    else if (value && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) visit(item, [...path, key]);
    }
  }
  parameters.forEach((_parameter, index) => visit(undefined, [index]));
  for (const trial of trials) trial.args.forEach((value, index) => visit(value, [index]));
  return [...paths.values()];
}

function label(path: Path, parameters: readonly Parameter[]): string {
  const [first, ...children] = path;
  return (parameters[Number(first)]?.name ?? "arg" + (Number(first) + 1)) + children.map((key) =>
    typeof key === "string" && /^[a-z_$][\w$]*$/iu.test(key) ? "." + key : "[" + JSON.stringify(key) + "]").join("");
}

/** Group reduced findings with predicates checked against every supplied passing trial. */
export function group(findings: Finding[], trials: Trial[], parameters: readonly Parameter[] = []): Group[] {
  return groupTrials(findings, trials, parameters);
}

export type ReportGroup = (index: number, category: Finding["category"], matches: (args: Input[]) => boolean) => void;

export function groupTrials(findings: Finding[], trials: Trial[], parameters: readonly Parameter[],
  reportGroup?: ReportGroup): Group[] {
  const groups: Group[] = [];
  const categories = new Set(findings.map((finding) => finding.category));
  const paths = pathsFrom([...trials, ...findings], parameters);
  const passing = trials.filter((trial) => trial.category === "same");
  const predicates = paths.flatMap((path) => checks.map((check) => ({
    text: label(path, parameters) + " " + check.label,
    test(args: Input[]) {
      const { value, present } = read(args, path);
      return check.test(value, present);
    },
  }))).filter((predicate) => !passing.some((trial) => predicate.test(trial.args)));

  for (const category of categories) {
    let remaining = findings.filter((finding) => finding.category === category);
    const failedInputs = new Map([...trials, ...remaining].filter((trial) => trial.category === category)
      .map((trial) => [snapshotKey(trial.args), trial.args]));
    while (remaining.length) {
      let best: { predicate: typeof predicates[number]; matching: Finding[]; evidence: number } | undefined;
      for (const predicate of predicates) {
        const matching = remaining.filter((finding) => predicate.test(finding.args) &&
          (!finding.originalArgs || predicate.test(finding.originalArgs)));
        if (!matching.length || matching.length < (best?.matching.length ?? 0)) continue;
        const evidence = [...failedInputs.values()].filter(predicate.test).length;
        if (!best || matching.length > best.matching.length || evidence > best.evidence) {
          best = { predicate, matching, evidence };
        }
      }
      if (!best) {
        reportGroup?.(groups.length, category, () => true);
        groups.push({ category, predicate: null, findings: remaining, matchingTrials: 0 });
        break;
      }
      reportGroup?.(groups.length, category, best.predicate.test);
      groups.push({ category, predicate: best.predicate.text, findings: best.matching, matchingTrials: best.evidence });
      const used = new Set(best.matching);
      remaining = remaining.filter((finding) => !used.has(finding));
    }
  }
  return groups;
}
