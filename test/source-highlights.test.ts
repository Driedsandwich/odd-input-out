import { expect, it } from "vitest";
import { changedLines } from "../src/app/source-highlights.ts";

it("marks replacements, insertions and deletions without marking aligned lines", () => {
  const before = ["start", "old", "keep", "removed", "repeat", "repeat", "end"];
  const after = ["start", "new", "keep", "repeat", "repeat", "added", "end"];
  expect(changedLines(before, after)).toEqual([new Set([1, 3]), new Set([1, 5])]);
});

it("marks inserted blank lines and reports no changes for identical source", () => {
  const before = ["start", "end"];
  expect(changedLines(before, ["start", "", "end"])).toEqual([new Set(), new Set([1])]);
  expect(changedLines(before, before)).toEqual([new Set(), new Set()]);
});
