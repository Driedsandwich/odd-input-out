import { specialDifference } from "./snapshot.ts";
import type { Analysis, Category, Comparison, Input, RunResult, Runner } from "./types.ts";

export interface CompareOptions {
  timeoutMs?: number;
  /** Total observations per implementation. Defaults to 2. */
  repetitions?: number;
}

function classify(before: RunResult, after: RunResult): Category {
  if (before.status === "error") throw new Error("BEFORE runner error: " + before.message);
  if (after.status === "error") throw new Error("AFTER runner error: " + after.message);
  if (before.status === "timeout" || after.status === "timeout") return "timeout";
  const a = before.observation;
  const b = after.observation;
  if (a.outcome.kind !== b.outcome.kind) return "one-throws";
  if (JSON.stringify(a.outcome.value) !== JSON.stringify(b.outcome.value)) {
    return a.outcome.kind === "throw" ? "different-throws"
      : specialDifference(a.outcome.value, b.outcome.value) ?? "different-return";
  }
  if (JSON.stringify(a.argumentsAfter) !== JSON.stringify(b.argumentsAfter)) {
    return "different-mutation";
  }
  return "same";
}

/** Compare the return or throw and final argument state on independent input copies. */
export async function compare(runner: Runner, before: Analysis, after: Analysis, args: readonly Input[],
  options: CompareOptions = {}): Promise<Comparison> {
  const { repetitions = 2, timeoutMs } = options;
  if (!Number.isSafeInteger(repetitions) || repetitions < 2) throw new Error("repetitions must be an integer of at least 2");
  async function runPair() {
    const first = await runner.run(before.program, structuredClone(args), timeoutMs);
    const second = await runner.run(after.program, structuredClone(args), timeoutMs);
    return { before: first, after: second };
  }
  const first = await runPair();
  const category = classify(first.before, first.after);
  if (category === "timeout") return { ...first, category };

  const repeats: { before: RunResult; after: RunResult }[] = [];
  for (let index = 1; index < repetitions; index++) {
    const next = await runPair();
    repeats.push(next);
    const repeatedCategory = classify(next.before, next.after);
    if (repeatedCategory === "timeout") return { ...next, category: "timeout" };
    if (JSON.stringify(first.before) !== JSON.stringify(next.before) ||
        JSON.stringify(first.after) !== JSON.stringify(next.after)) {
      return { ...first, category: "non-deterministic", repeats };
    }
  }
  return { ...first, category };
}
