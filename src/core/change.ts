import { isArrayIndex, snapshot, snapshotEntries, snapshotKey, snapshotRecord } from "./snapshot.ts";
import type { Finding, Input, MergedFinding, RunResult, Snapshot, Trial } from "./types.ts";

function valueType(value: Snapshot): Snapshot {
  return value === null ? "null" : snapshotRecord(value)?.type ?? typeof value;
}

function numberKind(value: Snapshot): string {
  const tag = snapshotRecord(value)?.value;
  if (tag === "NaN") return "NaN";
  if (tag === "Infinity" || tag === "-Infinity") return "infinite";
  return "finite";
}

function hasReference(value: Snapshot): boolean {
  if (!value || typeof value !== "object") return false;
  return snapshotRecord(value)?.type === "reference" || Object.values(value).some(hasReference);
}

function isReorder(before: [string, Snapshot][], after: [string, Snapshot][]): boolean {
  function parts(entries: [string, Snapshot][]) {
    const indexed: string[] = [];
    const properties: [string, Snapshot][] = [];
    for (const [key, value] of entries) {
      if (isArrayIndex(key)) indexed.push(JSON.stringify(value));
      else properties.push([key, value]);
    }
    return JSON.stringify([indexed.sort(), properties]);
  }
  return !before.some(([, value]) => hasReference(value)) && !after.some(([, value]) => hasReference(value))
    && parts(before) === parts(after);
}

type Change = Snapshot[];

function difference(before: Snapshot | undefined, after: Snapshot | undefined): Change {
  if (JSON.stringify(before) === JSON.stringify(after)) return [];
  if (before === undefined) return ["add", valueType(after!)];
  if (after === undefined) return ["remove", valueType(before)];
  const a = valueType(before);
  const b = valueType(after);
  if (a !== b) return ["replace", a, b];
  if (a === "number") {
    const kinds = [numberKind(before), numberKind(after)];
    if (kinds.some((kind) => kind !== "finite")) return kinds;
    const left = typeof before === "number" ? before : -0;
    const right = typeof after === "number" ? after : -0;
    return [left === right ? (Object.is(right, -0) ? "to -0" : "to +0") : left < right ? "increase" : "decrease"];
  }
  if (a === "error" || a === "reference" || a === "boolean") return [a, before, after];
  if (a !== "array" && a !== "object") return ["change", a];

  const left = snapshotRecord(before);
  const right = snapshotRecord(after);
  const oldEntries = snapshotEntries(left);
  const newEntries = snapshotEntries(right);
  const oldLength = Number(left?.length);
  const newLength = Number(right?.length);
  if (a === "array" && oldLength === newLength && isReorder(oldEntries, newEntries)) return ["reorder"];

  const oldFields = new Map(oldEntries);
  const newFields = new Map(newEntries);
  const keys = [...new Set([...oldFields.keys(), ...newFields.keys()])].sort();
  const changes: Change = [a];
  if (a === "array" && oldLength !== newLength) changes.push(oldLength < newLength ? "grow" : "shrink");
  for (const key of keys) {
    const edit = difference(oldFields.get(key), newFields.get(key));
    if (edit.length) changes.push([key, edit]);
  }
  return changes;
}

function outcomeKind(result: RunResult): Snapshot {
  if (result.status !== "completed") return result.status;
  const { thenable, outcome } = result.observation;
  return [thenable, outcome.kind, outcome.kind === "throw" ? outcome.value : valueType(outcome.value)];
}

/** Describe the observable change, independent of the concrete example where possible. */
export function changeKey({ args, category, before, after }: Trial): string {
  const key: Snapshot[] = [category, outcomeKind(before), outcomeKind(after)];
  if (before.status === "completed" && after.status === "completed") {
    const left = before.observation;
    const right = after.observation;
    if (left.outcome.kind === "return" && right.outcome.kind === "return") {
      key.push(difference(left.outcome.value, right.outcome.value));
    }
    if (JSON.stringify(left.argumentsAfter) !== JSON.stringify(right.argumentsAfter)) {
      const original = new Map(snapshotEntries(snapshotRecord(snapshot(args))));
      const a = new Map(snapshotEntries(snapshotRecord(left.argumentsAfter)));
      const b = new Map(snapshotEntries(snapshotRecord(right.argumentsAfter)));
      for (const index of new Set([...a.keys(), ...b.keys()])) {
        const edit = difference(a.get(index), b.get(index));
        if (edit.length) {
          key.push([index, difference(original.get(index), a.get(index)), difference(original.get(index), b.get(index)), edit]);
        }
      }
    }
  }
  return JSON.stringify(key);
}

function inputSize(value: Input): number {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return 24;
    const magnitude = String(Math.abs(value));
    return magnitude.includes("e") ? 16 + magnitude.length : magnitude.length + (Object.is(value, -0) ? 1 : 0);
  }
  if (typeof value === "string") return JSON.stringify(value).length;
  if (Array.isArray(value)) return 2 + value.reduce<number>((size, item) => size + inputSize(item) + 1, 0);
  if (value && typeof value === "object") {
    return 2 + Object.entries(value).reduce((size, [key, item]) => size + key.length + inputSize(item) + 1, 0);
  }
  return String(value).length;
}

export function mergeFindings(findings: Finding[]): MergedFinding[] {
  const changes = new Map<string, { representative: Finding; size: number; inputs: Map<string, Input[]> }>();
  for (const finding of findings) {
    const input = snapshotKey(finding.args);
    const key = finding.category === "non-deterministic" ? "unstable:" + input : changeKey(finding);
    const size = inputSize(finding.args);
    const known = changes.get(key);
    if (!known) {
      changes.set(key, { representative: finding, size, inputs: new Map([[input, finding.args]]) });
      continue;
    }
    known.inputs.set(input, finding.args);
    if (size < known.size || (size === known.size && finding.locallyMinimal && !known.representative.locallyMinimal)) {
      known.representative = finding;
      known.size = size;
    }
  }
  return [...changes.values()].map(({ representative, inputs }) => {
    inputs.delete(snapshotKey(representative.args));
    const reducedInputs = [representative.args, ...inputs.values()];
    return { ...representative, reducedInputCount: reducedInputs.length, reducedInputs };
  });
}
