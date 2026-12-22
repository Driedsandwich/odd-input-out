import type { Snapshot } from "./types.ts";

export function snapshotRecord(value: Snapshot | undefined): Record<string, Snapshot> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;
}

export function snapshotEntries(value: Record<string, Snapshot> | undefined): [string, Snapshot][] {
  return (value?.entries as [string, Snapshot][] | undefined) ?? [];
}

export function isArrayIndex(key: string): boolean {
  const index = Number(key);
  return Number.isInteger(index) && index >= 0 && index < 2 ** 32 - 1 && String(index) === key;
}

/** Capture own enumerable data, special primitive values and cyclic references. */
export function snapshot(value: unknown): Snapshot {
  return snapshotOrdered(value);
}

export function snapshotOrdered(value: unknown, objectOrders?: Record<string, string[]>): Snapshot {
  const seen = new Map<object, number>();
  function visit(item: unknown, path: (string | number)[] | undefined): Snapshot {
    if (item === null || typeof item === "boolean" || typeof item === "string") return item;
    if (typeof item === "undefined") return { type: "undefined" };
    if (typeof item === "number") {
      if (Object.is(item, -0)) return { type: "number", value: "-0" };
      return Number.isFinite(item) ? item : { type: "number", value: String(item) };
    }
    if (typeof item === "bigint") return { type: "bigint", value: String(item) };
    if (typeof item !== "object" && typeof item !== "function") throw new Error("Cannot snapshot a value of type " + typeof item);
    const previous = seen.get(item);
    if (previous !== undefined) return { type: "reference", id: previous };
    seen.set(item, seen.size);
    if (typeof item === "function") return { type: "function" };
    if (Object.getOwnPropertySymbols(item).some((key) => Object.prototype.propertyIsEnumerable.call(item, key))) {
      throw new Error("Cannot snapshot enumerable symbol keys");
    }

    const properties = (keys: string[]) => keys.sort().map((key): Snapshot => {
      const descriptor = Object.getOwnPropertyDescriptor(item, key);
      if (!descriptor || !("value" in descriptor)) throw new Error("Cannot snapshot an accessor property");
      return [key, visit(descriptor.value, path && [...path, key])];
    });

    if (Array.isArray(item)) return { type: "array", length: item.length, entries: properties(Object.keys(item)) };
    if (item instanceof Error) {
      const cause = Object.getOwnPropertyDescriptor(item, "cause");
      if (cause && !("value" in cause)) throw new Error("Cannot snapshot an accessor property");
      return { type: "error", name: visit(item.name, path && [...path, "name"]),
        message: visit(item.message, path && [...path, "message"]), cause: visit(cause?.value, path && [...path, "cause"]),
        entries: properties(Object.keys(item).filter((key) => !["name", "message", "cause", "stack"].includes(key))) };
    }
    if (item instanceof Date) return { type: "date", value: visit(item.getTime(), path) };
    if (item instanceof RegExp) return { type: "regexp", source: visit(item.source, path && [...path, "source"]),
      flags: visit(item.flags, path && [...path, "flags"]), lastIndex: visit(item.lastIndex, path && [...path, "lastIndex"]) };
    if (item instanceof Map) return { type: "map", entries: [...item].map(([key, value], index) =>
      [visit(key, path && [...path, index, 0]), visit(value, path && [...path, index, 1])]) };
    if (item instanceof Set) return { type: "set", entries: [...item].map((value, index) => visit(value, path && [...path, index])) };
    if (ArrayBuffer.isView(item)) {
      if (item instanceof DataView) {
        return { type: "DataView", bytes: Array.from(new Uint8Array(item.buffer, item.byteOffset, item.byteLength)) };
      }
      return { type: Object.prototype.toString.call(item).slice(8, -1),
        entries: Array.from(item as unknown as ArrayLike<number | bigint>, (value) => visit(value, path)) };
    }
    if (item instanceof ArrayBuffer) return { type: "ArrayBuffer", bytes: Array.from(new Uint8Array(item)) };
    const prototype: unknown = Object.getPrototypeOf(item);
    if (prototype === Object.prototype || prototype === null) {
      const keys = Object.keys(item);
      if (path && keys.length > 1) objectOrders![JSON.stringify(path)] = [...keys];
      return { type: "object", entries: properties(keys) };
    }
    throw new Error("Cannot snapshot an unsupported object");
  }
  return visit(value, objectOrders ? [] : undefined);
}

export const snapshotKey = (value: unknown): string => JSON.stringify(snapshot(value));

/** Find a numeric distinction at corresponding positions in canonical snapshots. */
export function specialDifference(left: Snapshot, right: Snapshot): "negative-zero" | "nan" | undefined {
  function numberValue(value: Snapshot): number | undefined {
    if (typeof value === "number") return value;
    if (value !== null && typeof value === "object" && !Array.isArray(value) && value.type === "number") {
      return Number(value.value);
    }
    return undefined;
  }
  const a = numberValue(left);
  const b = numberValue(right);
  if (Number.isNaN(a) !== Number.isNaN(b)) return "nan";
  if (a === 0 && b === 0 && !Object.is(a, b)) return "negative-zero";
  if (Array.isArray(left) && Array.isArray(right)) {
    for (let index = 0; index < Math.min(left.length, right.length); index++) {
      const a = left[index]!;
      const b = right[index]!;
      // Record entries are keyed. Compare only aligned entries when their keys match.
      if (Array.isArray(a) && Array.isArray(b) && typeof a[0] === "string" &&
          typeof b[0] === "string" && a[0] !== b[0]) continue;
      const category = specialDifference(a, b);
      if (category) return category;
    }
  } else if (left && right && typeof left === "object" && typeof right === "object" &&
             !Array.isArray(left) && !Array.isArray(right) && left.type === right.type) {
    if (left.type === "object" || left.type === "array" || left.type === "error") {
      const entries = new Map((right.entries as [string, Snapshot][] | undefined) ?? []);
      for (const [key, value] of (left.entries as [string, Snapshot][] | undefined) ?? []) {
        if (!entries.has(key)) continue;
        const category = specialDifference(value, entries.get(key)!);
        if (category) return category;
      }
      return undefined;
    }
    for (const key of Object.keys(left)) {
      if (!Object.hasOwn(right, key)) continue;
      const category = specialDifference(left[key]!, right[key]!);
      if (category) return category;
    }
  }
  return undefined;
}
