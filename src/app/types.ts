import type { Category, FindingCategory, RunResult, Snapshot } from "../core/types.ts";

export interface FormInput {
  before: string;
  after: string;
  functionName: string;
  seed: string;
  cases: string;
}

export interface RunInput {
  before: string;
  after: string;
  functionName: string;
  seed: number;
  cases: number;
}

export type TrialGroup = { kind: "category"; category: Category } | { kind: "finding"; index: number };

export interface TriedInput {
  readonly input: Snapshot;
  readonly before: RunResult;
  readonly after: RunResult;
  readonly result: "same" | "different" | "inconclusive";
  readonly category: Category;
  readonly reason?: string;
  readonly group: TrialGroup;
  readonly findingIndex: number | null;
}

export interface FindingGroup {
  readonly category: FindingCategory;
  readonly predicate: string | null;
  readonly matchingTrials: number;
}

export type TestExport = { kind: "available"; text: string; message: string } | { kind: "unavailable"; message: string };

export interface FindingDetails {
  readonly category: FindingCategory;
  readonly reducedInput: Snapshot;
  readonly reducedInputCount: number;
  readonly reducedInputs: readonly Snapshot[];
  readonly before: RunResult;
  readonly after: RunResult;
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
  readonly inconclusive: number;
}

interface FinishedState extends CommonState {
  readonly functionName: string;
  readonly generatedCases: number;
  readonly groups: readonly FindingGroup[];
  readonly different: number;
  readonly countSentence: string;
  readonly guessedParameters: readonly string[];
  readonly timeoutBudgetExhausted: boolean;
}

export type AppState =
  | CommonState & { readonly status: "empty"; readonly message: string }
  | CommonState & { readonly status: "working"; readonly progress: Progress }
  | FinishedState & { readonly status: "result"; readonly findings: readonly FindingDetails[]; readonly selectedFinding: number }
  | FinishedState & { readonly status: "no-finding" }
  | FinishedState & { readonly status: "inconclusive" }
  | CommonState & { readonly status: "unsupported-input"; readonly field: ErrorField; readonly message: string }
  | CommonState & { readonly status: "error"; readonly code: ErrorCode; readonly message: string };
