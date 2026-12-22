import type { ErrorField, FindingDetails, FindingGroup, Progress, TrialGroup, TriedInput } from "./types.ts";

export type WorkerUpdate =
  | { kind: "progress"; progress: Progress; trials: TriedInput[] }
  | { kind: "complete"; functionName: string; generatedCases: number; trialGroups: TrialGroup[];
      trialFindings: (number | null)[]; groups: FindingGroup[];
      findings: FindingDetails[]; guessedParameters: string[]; timeoutBudgetExhausted: boolean }
  | { kind: "unsupported-input"; field: ErrorField; message: string }
  | { kind: "error"; code: "execution" | "timeout"; message: string };
