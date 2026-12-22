import type { Category, Input } from "../core/types.ts";

export interface Sample {
  id: string;
  before: string;
  after: string;
  expected: { category: Category; witness: Input[]; explanation: string };
}

export const samples: readonly Sample[] = [
  {
    id: "shipping-total",
    before: `export function shippingTotal(items: number[]) {
  return items.length === 0 ? 0 : items.reduce((sum, item) => sum + item);
}`,
    after: `export function shippingTotal(items: number[]) {
  return items.reduce((sum, item) => sum + item);
}`,
    expected: { category: "one-throws", witness: [[]], explanation: "An empty cart had a zero shipping total." },
  },
  {
    id: "service-fee",
    before: `export function serviceFee(netCents: number) {
  return netCents < 5000 ? 250 : 0;
}`,
    after: `export function serviceFee(netCents: number) {
  return netCents <= 5000 ? 250 : 0;
}`,
    expected: { category: "different-return", witness: [5000], explanation: "Exactly 5000 cents used to qualify for the waiver." },
  },
  {
    id: "label-initial",
    before: `export function labelInitial(label: string) {
  return Array.from(label)[0] ?? "";
}`,
    after: `export function labelInitial(label: string) {
  return label[0] ?? "";
}`,
    expected: { category: "different-return", witness: ["😀"], explanation: "The first code point can occupy two UTF-16 units." },
  },
  {
    id: "first-priority",
    before: `export function firstPriority(priorities: number[]) {
  return [...priorities].sort()[0] ?? null;
}`,
    after: `export function firstPriority(priorities: number[]) {
  return priorities.sort()[0] ?? null;
}`,
    expected: { category: "different-mutation", witness: [[2, 1]], explanation: "The caller's priority list used to keep its order." },
  },
  {
    id: "round-offset",
    before: `export function roundOffset(offset: number) {
  return Math.round(offset);
}`,
    after: `export function roundOffset(offset: number) {
  const rounded = Math.round(offset);
  return rounded === 0 ? 0 : rounded;
}`,
    expected: { category: "negative-zero", witness: [-0.5], explanation: "Rounding retains the sign of an offset just below zero." },
  },
  {
    id: "require-reference",
    before: `export function requireReference(raw: string) {
  const reference = raw.trim();
  if (reference === "") throw new RangeError("Reference is required");
  return reference;
}`,
    after: `export function requireReference(raw: string) {
  const reference = raw.trim();
  if (reference === "") throw new TypeError("Reference is required");
  return reference;
}`,
    expected: { category: "different-throws", witness: [" "], explanation: "Callers handling RangeError observe a different exception class." },
  },
  {
    id: "active-tags",
    before: `type Tag = readonly [name: string, active?: boolean];
interface Filter { tags: Tag[]; state?: "all" | "active" | null }
export function activeTags({ tags, state }: Filter) {
  const result: string[] = [];
  for (const [name, active] of tags) {
    if (state !== "active" || active === true) result.push(name);
  }
  return result;
}`,
    after: `type Tag = readonly [name: string, active?: boolean];
interface Filter { tags: Tag[]; state?: "all" | "active" | null }
export function activeTags({ tags, state }: Filter) {
  return tags.filter(([, active]) => state !== "active" || active === true).map(([name]) => name);
}`,
    expected: { category: "same", witness: [{ tags: [["stock", true], ["draft"]], state: "active" }],
      explanation: "Both retain the same permitted names in their original order." },
  },
  {
    id: "normalise-label",
    before: `export const normaliseLabel = (label) => label.trim().toLowerCase();`,
    after: `export const normaliseLabel = (label) => {
  const stripped = label.trim();
  return stripped.toLowerCase();
};`,
    expected: { category: "same", witness: ["  Draft  "], explanation: "Both perform the same two string operations in order." },
  },
];
