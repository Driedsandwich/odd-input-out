import { isArrayIndex, snapshotEntries, snapshotRecord } from "./snapshot.ts";
import type { Input, Parameter, RunResult, Shape, Snapshot } from "./types.ts";

export function inputText(value: Input): string {
  if (value === undefined) return "undefined";
  if (typeof value === "number") return Object.is(value, -0) ? "-0" : String(value);
  if (Array.isArray(value)) return "[" + value.map(inputText).join(", ") + "]";
  if (value !== null && typeof value === "object") return "{ " + Object.entries(value)
    .map(([key, item]) => "[" + JSON.stringify(key) + "]: " + inputText(item)).join(", ") + " }";
  return JSON.stringify(value);
}

function fieldsText(entries: [string, Snapshot][]): string {
  return entries.length
    ? "{ " + entries.map(([key, value]) => JSON.stringify(key) + ": " + snapshotText(value)).join(", ") + " }"
    : "{}";
}

function arrayItems(length: number, entries: [string, Snapshot][]): string[] {
  const items: string[] = [];
  const indexed = entries.filter(([key]) => isArrayIndex(key)).sort(([a], [b]) => Number(a) - Number(b));
  let next = 0;
  function holes(count: number) {
    if (count > 0) items.push(count === 1 ? "<hole>" : `<${count} holes>`);
  }
  for (const [key, value] of indexed) {
    holes(Number(key) - next);
    items.push(snapshotText(value));
    next = Number(key) + 1;
  }
  holes(length - next);
  return items;
}

export function snapshotText(value: Snapshot): string {
  const record = snapshotRecord(value);
  if (!record) return Array.isArray(value) ? "[" + value.map(snapshotText).join(", ") + "]" : JSON.stringify(value);
  switch (record.type) {
    case "undefined": return "undefined";
    case "number": return String(record.value);
    case "bigint": return record.value + "n";
    case "array": {
      const entries = snapshotEntries(record);
      const properties = entries.filter(([key]) => !isArrayIndex(key));
      const items = arrayItems(Number(record.length), entries);
      return "[" + items.join(", ") + "]" + (properties.length ? " with " + fieldsText(properties) : "");
    }
    case "object": return fieldsText(snapshotEntries(record));
    case "function": return "<function>";
    case "reference": return `<ref #${record.id}>`;
    case "error": {
      const name = typeof record.name === "string" ? record.name : snapshotText(record.name!);
      const cause = snapshotRecord(record.cause)?.type === "undefined" ? "" : ", { cause: " + snapshotText(record.cause!) + " }";
      const properties = snapshotEntries(record);
      return `${name}(${snapshotText(record.message!)}${cause})` + (properties.length ? " with " + fieldsText(properties) : "");
    }
    case "date": return `Date(${snapshotText(record.value!)})`;
    case "regexp": return `RegExp(${snapshotText(record.source!)}, ${snapshotText(record.flags!)}, lastIndex=${snapshotText(record.lastIndex!)})`;
    case "map": return `Map(${snapshotText(record.entries!)})`;
    case "set": return `Set(${snapshotText(record.entries!)})`;
    default: {
      const contents = record.bytes ?? record.entries;
      return contents === undefined ? fieldsText(Object.entries(record)) : `${record.type}(${snapshotText(contents)})`;
    }
  }
}

export function callText(name: string, args: Snapshot): string {
  const record = snapshotRecord(args);
  return `${name}(${arrayItems(Number(record?.length), snapshotEntries(record)).join(", ")})`;
}

export function reducedInputCountText(count: number): string {
  return `${count} reduced ${count === 1 ? "input" : "inputs"}`;
}

export function outcomeText(result: RunResult): string {
  switch (result.status) {
    case "completed": {
      const { outcome, thenable } = result.observation;
      const verb = thenable ? (outcome.kind === "throw" ? "rejected" : "fulfilled") : outcome.kind;
      return verb + " " + snapshotText(outcome.value);
    }
    case "timeout": return "timed out";
    case "error": return result.message;
    case "unrecordable": return result.reason;
  }
}

export function argumentChangesText(input: Snapshot, result: RunResult): string[] {
  if (result.status !== "completed") return [];
  const oldEntries = new Map(snapshotEntries(snapshotRecord(input)));
  const newEntries = new Map(snapshotEntries(snapshotRecord(result.observation.argumentsAfter)));
  const keys = [...new Set([...oldEntries.keys(), ...newEntries.keys()])].sort((a, b) => Number(a) - Number(b));
  return keys.flatMap((key) => {
    const before = oldEntries.get(key);
    const after = newEntries.get(key);
    return JSON.stringify(before) === JSON.stringify(after) ? []
      : [`argument ${Number(key) + 1} became ${after === undefined ? "<hole>" : snapshotText(after)}`];
  });
}

function shapeText(shape: Shape): string {
  switch (shape.kind) {
    case "literal":
      return shape.value === undefined ? "undefined" : Object.is(shape.value, -0) ? "-0" : JSON.stringify(shape.value);
    case "union":
      return shape.options.map(shapeText).join(" | ");
    case "array":
      return `Array<${shapeText(shape.element)}>`;
    case "tuple": {
      const slots = shape.slots.map(({ shape, optional }) => optional ? `(${shapeText(shape)})?` : shapeText(shape));
      if (shape.rest) slots.push(`...Array<${shapeText(shape.rest)}>`);
      return `[${slots.join(", ")}]`;
    }
    case "object":
      return `{ ${Object.entries(shape.fields).map(([key, { shape, optional }]) =>
        `${JSON.stringify(key)}${optional ? "?" : ""}: ${shapeText(shape)}`).join(", ")} }`;
    default:
      return shape.kind;
  }
}

export function guessedParameters(parameters: readonly Parameter[]): string[] {
  return parameters.filter(({ guessed }) => guessed).map(({ name, shape, optional, rest }) =>
    `${rest ? "..." : ""}${name}${optional ? "?" : ""}: ${shapeText(shape)}`);
}
