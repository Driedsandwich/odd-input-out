import type { Category, Observation, Snapshot } from "../core/types.ts";

export interface FormInput {
  before: string;
  after: string;
  seed: string;
  cases: string;
}

export interface RunInput {
  before: string;
  after: string;
  seed: number;
  cases: number;
}

type Difference = Exclude<Category, "same">;
export type TrialGroup = { kind: "category"; category: Category } | { kind: "finding"; index: number };

export interface TriedInput {
  readonly input: Snapshot;
  readonly result: "same" | "different";
  readonly category: Category;
  readonly group: TrialGroup;
}

export interface FindingGroup {
  readonly category: Difference;
  readonly predicate: string | null;
  readonly matchingTrials: number;
}

export type TestExport = { kind: "available"; text: string; message: string } | { kind: "unavailable"; message: string };

export interface FindingDetails {
  readonly category: Difference;
  readonly reducedInput: Snapshot;
  readonly before: Observation;
  readonly after: Observation;
  readonly locallyMinimal: boolean;
  readonly vitest: TestExport;
}

export interface Progress {
  readonly phase: "preparing" | "checking" | "reducing" | "grouping";
  readonly generatedChecked: number;
  readonly generatedTotal: number | null;
}

export type ErrorCode = "worker" | "execution" | "timeout";
export type ErrorField = keyof FormInput;

interface CommonState {
  readonly input: Readonly<FormInput>;
  readonly trials: readonly TriedInput[];
}

interface FinishedState extends CommonState {
  readonly generatedCases: number;
  readonly groups: readonly FindingGroup[];
  readonly different: number;
  readonly countSentence: string;
}

export type AppState =
  | CommonState & { readonly status: "empty"; readonly message: string }
  | CommonState & { readonly status: "working"; readonly progress: Progress }
  | FinishedState & { readonly status: "result"; readonly findings: readonly FindingDetails[]; readonly selectedFinding: number }
  | FinishedState & { readonly status: "no-finding" }
  | CommonState & { readonly status: "unsupported-input"; readonly field: ErrorField; readonly message: string }
  | CommonState & { readonly status: "error"; readonly code: ErrorCode; readonly message: string };
