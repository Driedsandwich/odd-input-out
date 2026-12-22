/** Values the generator can pass to a function. Arrays contain no holes by default. */
export type Input = number | string | boolean | null | undefined | Input[] | { [key: string]: Input };

/** A field or tuple slot that may be absent. */
export interface Slot {
  shape: Shape;
  optional: boolean;
}

/** A finite description of the supported TypeScript input domains. */
export type Shape =
  | { kind: "number" | "string" | "boolean" }
  | { kind: "literal"; value: number | string | boolean | null | undefined }
  | { kind: "union"; options: Shape[] }
  | { kind: "array"; element: Shape }
  | { kind: "tuple"; slots: Slot[]; rest?: Shape }
  | { kind: "object"; fields: Record<string, Slot> };

export interface Parameter extends Slot {
  /** Source parameter name or a positional label for a binding pattern. */
  name: string;
  /** True when some or all of the shape came from inference. */
  guessed: boolean;
  /** A rest parameter receives the remaining positional arguments as an array. */
  rest: boolean;
}

/** Transpiled CommonJS evaluated anew for each invocation by a runner. */
export interface Program {
  code: string;
  entry: string;
}

export interface Analysis {
  name: string;
  /** How consumers can import the function. A private function needs a test export. */
  exportName: string | null;
  parameters: Parameter[];
  literals: { numbers: number[]; strings: string[] };
  program: Program;
}

/** JSON-safe snapshot. Tagged objects preserve special values and reference identity. */
export type Snapshot = null | string | number | boolean | Snapshot[] | { [key: string]: Snapshot };

export interface Observation {
  /** Whether the invocation returned a thenable before its outcome settled. */
  thenable: boolean;
  outcome: { kind: "return" | "throw"; value: Snapshot };
  argumentsAfter: Snapshot;
}

export type RunResult =
  | { status: "completed"; observation: Observation; objectOrders?: Record<string, string[]> }
  | { status: "timeout" }
  | { status: "unrecordable"; reason: string }
  | { status: "error"; message: string };

/** A runner must invoke a fresh evaluation and enforce its own per-call deadline. */
export interface Runner {
  run(program: Program, args: readonly Input[], timeoutMs?: number, side?: "before" | "after"): Promise<RunResult>;
  close(): Promise<void>;
}

export type Category =
  | "same"
  | "inconclusive"
  | "different-async"
  | "different-return"
  | "one-throws"
  | "different-throws"
  | "different-mutation"
  | "negative-zero"
  | "nan"
  | "timeout"
  | "non-deterministic";

export type FindingCategory = Exclude<Category, "same" | "inconclusive">;

export interface Comparison {
  category: Category;
  before: RunResult;
  after: RunResult;
  /** Explanation for an inconclusive comparison. */
  reason?: string;
  /** At least one returned object had a different property order during comparison. */
  propertyOrderDiffered?: boolean;
  /** Additional observations when repeated executions show instability. */
  repeats?: { before: RunResult; after: RunResult }[];
}

export interface Trial extends Comparison {
  args: Input[];
}

export interface Finding extends Trial {
  category: FindingCategory;
  /** The generated input that led to this reduced input. */
  originalArgs?: Input[];
  /** False when reduction stopped at its evaluation budget. */
  locallyMinimal: boolean;
}

export interface MergedFinding extends Finding {
  /** Count of distinct reduced inputs represented by this finding, including args. */
  reducedInputCount: number;
  /** Distinct reduced inputs, with the representative first. */
  reducedInputs: Input[][];
}

export interface Group<F extends Finding = Finding> {
  category: Finding["category"];
  /** A readable predicate. Null means the supported checks found no separating predicate. */
  predicate: string | null;
  findings: F[];
  /** Number of distinct observed inputs of this category covered by the predicate. */
  matchingTrials: number;
}
