import { specialDifference } from "./snapshot.ts";
import type { Analysis, Comparison, Input, RunResult, Runner } from "./types.ts";

export interface CompareOptions {
  timeoutMs?: number;
  /** Total observations per implementation. Defaults to 2. */
  repetitions?: number;
}

type Pair = Pick<Comparison, "before" | "after">;

function publicResult(result: RunResult): RunResult {
  return result.status === "completed" ? { status: "completed", observation: result.observation } : result;
}

function orderDiffers(before: Record<string, string[]> | undefined, after: Record<string, string[]> | undefined): boolean {
  return Object.entries(before ?? {}).some(([path, keys]) => {
    const other = after?.[path];
    if (!other) return false;
    const positions = new Map(other.map((key, index) => [key, index]));
    let last = -1;
    for (const key of keys) {
      const index = positions.get(key);
      if (index === undefined) continue;
      if (index < last) return true;
      last = index;
    }
    return false;
  });
}

function classify({ before, after }: Pair): Pick<Comparison, "category" | "reason"> {
  if (before.status === "error") throw new Error("BEFORE runner error: " + before.message);
  if (after.status === "error") throw new Error("AFTER runner error: " + after.message);
  if (before.status === "unrecordable" || after.status === "unrecordable") {
    const reasons = [
      before.status === "unrecordable" ? "BEFORE: " + before.reason : null,
      after.status === "unrecordable" ? "AFTER: " + after.reason : null,
    ];
    return { category: "inconclusive", reason: reasons.filter(Boolean).join(". ") };
  }
  if (before.status === "timeout" && after.status === "timeout") {
    return { category: "inconclusive", reason: "Both versions timed out." };
  }
  if (before.status === "timeout" || after.status === "timeout") return { category: "timeout" };
  const a = before.observation;
  const b = after.observation;
  if (a.thenable !== b.thenable) return { category: "different-async" };
  if (a.outcome.kind !== b.outcome.kind) return { category: "one-throws" };
  if (JSON.stringify(a.outcome.value) !== JSON.stringify(b.outcome.value)) {
    return { category: a.outcome.kind === "throw" ? "different-throws"
      : specialDifference(a.outcome.value, b.outcome.value) ?? "different-return" };
  }
  if (JSON.stringify(a.argumentsAfter) !== JSON.stringify(b.argumentsAfter)) {
    return { category: "different-mutation" };
  }
  return { category: "same" };
}

/** Compare settlement and final argument state on independent input copies. */
export async function compare(runner: Runner, before: Analysis, after: Analysis, args: readonly Input[],
  options: CompareOptions = {}): Promise<Comparison> {
  const { repetitions = 2, timeoutMs } = options;
  if (!Number.isSafeInteger(repetitions) || repetitions < 2) throw new Error("repetitions must be an integer of at least 2");

  let propertyOrderDiffered = false;
  async function runPair(): Promise<Comparison> {
    const [a, b] = await Promise.all([
      runner.run(before.program, structuredClone(args), timeoutMs, "before"),
      runner.run(after.program, structuredClone(args), timeoutMs, "after"),
    ]);
    if (a.status === "completed" && b.status === "completed") {
      propertyOrderDiffered ||= orderDiffers(a.objectOrders, b.objectOrders);
    }
    const pair = { before: publicResult(a), after: publicResult(b) };
    return { ...pair, ...classify(pair) };
  }

  let first: Comparison | undefined;
  const repeats: Pair[] = [];
  function report(result: Comparison): Comparison {
    return propertyOrderDiffered ? { ...result, propertyOrderDiffered } : result;
  }
  for (let index = 0; index < repetitions; index++) {
    let next = await runPair();
    if ((next.before.status === "timeout") !== (next.after.status === "timeout")) {
      const timedOutBefore = next.before.status === "timeout";
      next = await runPair();
      index++;
      if (next.category === "timeout" && (next.before.status === "timeout") !== timedOutBefore) {
        return report({ ...next, category: "inconclusive", reason: "The versions timed out on different attempts." });
      }
    }
    if (next.category === "timeout" || next.category === "inconclusive") return report(next);
    if (!first) {
      first = next;
      continue;
    }
    repeats.push({ before: next.before, after: next.after });
    if (JSON.stringify(first.before) !== JSON.stringify(next.before) ||
        JSON.stringify(first.after) !== JSON.stringify(next.after)) {
      return report({ ...first, category: "non-deterministic", repeats });
    }
  }
  return report(first!);
}
